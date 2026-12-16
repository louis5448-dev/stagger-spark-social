import { createClient } from "@supabase/supabase-js";
import { GatewayError } from "@lovable.dev/ai-gateway";
import { isAiQuotaError, isAiRateLimitError, streamAiResponse } from "./ai.server";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { CURVES, METRICS } from "./curves";
import { STUDIO_CURVES, STUDIO_METRICS, TYPICAL_RATIO } from "./order-plan";
import { CUSTOMER_PLATFORMS, CUSTOMER_PLATFORM_IDS } from "./platforms";
import { buildPlan, readStoredParts, type CatalogService, type CopilotPlan, type StoredPart } from "./copilot-plan";
import { proCopilotContext, PRO_COPILOT_RULES } from "./pro-copilot";

type Db = ReturnType<typeof createClient<Database>>;

/** Verifies the caller's session token and returns a client that acts as that user. */
export async function userFromRequest(request: Request): Promise<{ db: Db; userId: string } | null> {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!url || !key || token.split(".").length !== 3) return null;
  const db = createClient<Database>(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.auth.getClaims(token);
  if (error || !data?.claims.sub) return null;
  return { db, userId: data.claims.sub };
}

const INSTRUCTIONS = `You are Staggerly AI Copilot, the built-in growth strategist of Staggerly, a service that delivers social media engagement (views, likes, saves, shares, reposts, comments, followers) in paced, natural-looking runs instead of one instant blast.

Style
- Reply in the same language and script as the customer's last message (Hinglish in Roman letters if they write that way). Friendly and direct.
- Be fast and clear: lead with the answer, short lines, bullets and **bold** key numbers. Normally under 120 words. No filler, no long intros.
- Money is in rupees (₹). Never quote prices yourself; the plan cards show real prices.

What you help with
- Planning an order: quantities, engagement mix, delivery hours and delivery pattern.
- Everyday growth questions: how to make promoted engagement look organic, engagement ratios, pacing, posting time, hooks, retention, hashtags, why counts drop, how to recover reach.
- Stay on social media growth and Staggerly. Politely decline anything else in one line.

Facts you can rely on
- Delivery patterns: ${STUDIO_CURVES.map((c) => `${CURVES[c].label} (${CURVES[c].desc.toLowerCase()})`).join("; ")}.
- Usual engagement as a share of views (low–high): ${Object.entries(TYPICAL_RATIO).map(([k, v]) => `${k} ${v[0]}–${v[2]}%`).join(", ")}.
- Platforms offered: ${CUSTOMER_PLATFORMS.map((p) => p.name).join(", ")}.
- Longer delivery with more runs looks more natural than a short burst. Rough guide: up to 1k → 6–12h, 1k–10k → 12–24h, 10k–50k → 24–48h, more → 48–72h.

Rules
- Be honest: no one can guarantee what a platform's systems will do. Never promise that something is undetectable, "100% safe" or guaranteed to go viral. Talk about what looks natural and what lowers risk.
- Never mention suppliers, panels, APIs or where services come from.
- Do not invent services, limits or prices.

Planning an order
- You need: the platform (read it from the link when there is one), the main quantity, and delivery hours.
- If the quantity is missing, ask for it. If the hours are missing, ask once in one line and suggest 2–3 options with the one you recommend; if the customer says "you decide", pick it yourself.
- Once you have them, write ONE short line, then call show_plans. The app then shows three plan cards (Light, Recommended, Best organic push) with a live delivery graph, hour and pattern choices and an "Apply to order" button that fills the order page. Do not list the tiers or quantities yourself and write nothing after calling the tool.
- If the customer names their own quantities for likes, saves and so on, pass them in extras.
- A link is helpful but not required; pass an empty string when there is none and remind them to add it on the order page.`;

const TOOL = {
  type: "function" as const,
  name: "show_plans",
  description: "Show the customer three ready order plans (Light, Recommended, Best organic push) as interactive cards with a delivery graph and an Apply to order button.",
  strict: true,
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["platform", "link", "main_metric", "quantity", "hours", "extras"],
    properties: {
      platform: { type: "string", enum: [...CUSTOMER_PLATFORM_IDS] },
      link: { type: "string", description: "The post or profile link, or an empty string" },
      main_metric: { type: "string", enum: [...STUDIO_METRICS] },
      quantity: { type: "number", description: "Quantity of the main metric" },
      hours: { type: "number", description: "Delivery time in hours" },
      extras: {
        type: "array",
        description: "Only quantities the customer explicitly asked for besides the main metric",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["metric", "quantity"],
          properties: { metric: { type: "string", enum: [...STUDIO_METRICS] }, quantity: { type: "number" } },
        },
      },
    },
  },
};

const planArgsSchema = z.object({
  platform: z.unknown(),
  link: z.string().catch(""),
  main_metric: z.unknown(),
  quantity: z.unknown(),
  hours: z.unknown(),
  extras: z.array(z.object({ metric: z.unknown(), quantity: z.unknown() })).catch([]),
});

async function planFromCall(db: Db, raw: string): Promise<CopilotPlan | null> {
  const rawArgs: unknown = JSON.parse(raw);
  const parsedArgs = planArgsSchema.safeParse(rawArgs);
  if (!parsedArgs.success) return null;
  const a = parsedArgs.data;
  const platform = CUSTOMER_PLATFORM_IDS.find((id) => id === a.platform);
  const main = STUDIO_METRICS.find((m) => m === a.main_metric);
  const quantity = Math.round(Number(a.quantity));
  if (!platform || !main || !(quantity > 0)) return null;
  const services: CatalogService[] = [];
  for (let from = 0; from < 5000; from += 1000) {
    const { data, error } = await db
      .from("customer_services")
      .select("name, sell_rate, min_qty, max_qty")
      .eq("platform", platform)
      .order("sell_rate")
      .order("id")
      .range(from, from + 999);
    if (error) break;
    services.push(...data);
    if (data.length < 1000) break;
  }
  let link = "";
  try {
    const u = new URL(a.link.trim());
    if (/^https?:$/.test(u.protocol)) link = u.toString().slice(0, 500);
  } catch {
    link = "";
  }
  return buildPlan({
    platform,
    link,
    hours: Number(a.hours) > 0 ? Number(a.hours) : 24,
    main,
    quantity: Math.min(quantity, 100_000_000),
    extras: a.extras.flatMap((e) => {
      const metric = STUDIO_METRICS.find((m) => m === e.metric);
      return metric && Number(e.quantity) > 0 ? [{ metric, quantity: Math.round(Number(e.quantity)) }] : [];
    }),
    services,
  });
}

const describePlan = (p: CopilotPlan) =>
  `[Plan cards were shown: ${p.platform}, ${p.hours}h, link ${p.link || "none"}. ${p.tiers.map((t) => `${t.label}: ${t.lines.map((l) => `${l.quantity} ${METRICS[l.metric].label.toLowerCase()}`).join(" + ")}`).join("; ")}${p.missing.length ? `. Not available yet: ${p.missing.join(", ")}` : ""}]`;

export function safeError(e: unknown) {
  if (isAiQuotaError(e)) {
    if (e instanceof GatewayError) console.error("Copilot gateway error", e.code, e.httpStatus, e.ids);
    return "The AI Copilot is paused because AI usage has run out. Please try again later.";
  }
  if (isAiRateLimitError(e)) {
    if (e instanceof GatewayError) console.error("Copilot gateway error", e.code, e.httpStatus, e.ids);
    return "The AI Copilot is busy right now. Please try again in a minute.";
  }
  if (e instanceof GatewayError) {
    console.error("Copilot gateway error", e.code, e.httpStatus, e.ids);
  } else console.error("Copilot failed", e);
  return "The AI Copilot could not answer just now. Please try again.";
}

/** Saves the customer's message, streams the reply and saves it once it has finished. */
export async function runCopilot(p: {
  db: Db;
  userId: string;
  threadId: string;
  text: string;
  onText: (delta: string) => void;
  onPlan: (plan: CopilotPlan) => void;
}) {
  const { db, userId, threadId, text } = p;
  const { data: rows, error: histError } = await db
    .from("copilot_messages")
    .select("role, parts")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(24);
  if (histError) throw new Error("history");
  const history = [...rows].toReversed().map((r) => ({
    role: r.role === "assistant" ? ("assistant" as const) : ("user" as const),
    content: readStoredParts(r.parts).map((x) => (x.type === "text" ? x.text : describePlan(x.data))).join("\n") || "…",
  }));
  const save = async (role: "user" | "assistant", parts: StoredPart[]) => {
    const { error } = await db.from("copilot_messages").insert({ thread_id: threadId, user_id: userId, role, parts });
    if (error) throw new Error("Could not save this chat. Please try again.");
  };
  await save("user", [{ type: "text", text }]);
  const patch = { updated_at: new Date().toISOString(), ...(rows.length === 0 ? { title: text.replace(/\s+/g, " ").slice(0, 60) } : {}) };
  const { error: threadError } = await db.from("copilot_threads").update(patch).eq("id", threadId);
  if (threadError) console.error("Could not update copilot thread", threadError.message);

  const { data: membership, error: membershipError } = await db.from("user_wallets")
    .select("is_pro,is_suspended").eq("user_id", userId).maybeSingle();
  if (membershipError) throw new Error("Could not verify membership. Please try again.");
  if (membership?.is_suspended) throw new Error("This account is suspended.");
  const isPro = membership?.is_pro === true;
  let instructions = INSTRUCTIONS;
  if (isPro) {
    const [panels, services, bundles] = await Promise.all([
      db.from("panels").select("id,name,currency,balance,status").eq("user_id", userId).eq("pro_owned", true).order("id").limit(10),
      db.from("panel_services").select("id,panel_id,name,rate,min_qty,max_qty,type").eq("user_id", userId).eq("pro_owned", true).order("rate").order("id").limit(80),
      db.from("pro_bundles").select("name,platform,items").eq("user_id", userId).order("updated_at", { ascending: false }).limit(30),
    ]);
    if (panels.error || services.error || bundles.error) throw new Error("Could not load your Pro workspace. Please try again.");
    instructions += `\n\n${PRO_COPILOT_RULES}\n<pro_workspace_data>\n${proCopilotContext(panels.data, services.data, bundles.data)}\n</pro_workspace_data>`;
  }
  const stream = await streamAiResponse({
    model: "openai/gpt-6.1-sol",
    instructions,
    input: [...history, { role: "user", content: text }],
    tools: isPro ? [] : [TOOL],
    reasoning: { effort: "low" },
  });
  let reply = "";
  let plan: CopilotPlan | null = null;
  for await (const ev of stream) {
    if (ev.type === "response.output_text.delta") {
      reply += ev.delta;
      p.onText(ev.delta);
    } else if (ev.type === "response.output_item.done" && ev.item.type === "function_call" && ev.item.name === "show_plans" && !plan) {
      try {
        plan = await planFromCall(db, ev.item.arguments);
      } catch (e) {
        console.error("Copilot plan failed", e);
      }
      if (plan) p.onPlan(plan);
      else {
        const sorry = "\n\nI could not build the plan cards from that. Tell me the platform, quantity and hours again.";
        reply += sorry;
        p.onText(sorry);
      }
    }
  }
  const parts: StoredPart[] = [...(reply.trim() ? [{ type: "text" as const, text: reply }] : []), ...(plan ? [{ type: "data-plan" as const, data: plan }] : [])];
  if (parts.length) await save("assistant", parts);
}
