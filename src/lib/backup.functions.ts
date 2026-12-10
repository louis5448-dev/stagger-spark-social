import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { rankServices, recommendedPool } from "./service-finder";
import { toInr } from "./currency";
import { guessMetric } from "./curves";
export const getBackupServices = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ platform: z.string().max(40), metric: z.string().max(20), quantity: z.number().int().min(1).max(100000000), priority: z.enum(["fast", "retention", "price"]) }).parse(d)).handler(async ({ data, context }) => {
  const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (role.error || role.data !== true) throw new Error("Admin access required");
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const { referenceRates } = await import("./currency.server");
  const fx = await referenceRates();
  const [{ data: services, error }, { data: runs }, { data: panels }] = await Promise.all([
    admin.from("panel_services").select("id,panel_id,name,category,platform,type,min_qty,max_qty,rate,refill,visible").eq("platform", data.platform).eq("pro_owned", false).lte("min_qty", data.quantity).gte("max_qty", data.quantity).order("rate").limit(2000),
    admin.from("runs").select("id,task_id,seq,quantity,status,error,dispatch_panel_id,dispatch_service_id,planned_at,tasks(name)").order("planned_at", { ascending: false }).limit(50),
    admin.from("panels").select("id,name,currency").eq("pro_owned", false),
  ]);
  if (error) throw new Error("Unable to load backup services");
  const matched = (services ?? []).filter((s) => guessMetric(s.name) === data.metric).map((s) => ({ ...s, costInr: toInr(s.rate, panels?.find((p) => p.id === s.panel_id)?.currency, fx.rates) }));
  const ranked = rankServices(matched, data);
  return { candidates: matched, recommended: recommendedPool(ranked), ranked: ranked.slice(0, 10), panels: panels ?? [], runs: runs ?? [], capped: services?.length === 2000, stale: fx.stale };
});
