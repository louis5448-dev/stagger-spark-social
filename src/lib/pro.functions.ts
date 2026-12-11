import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { METRIC_IDS } from "./curves";
import { MAX_RUNS, STUDIO_CURVES } from "./order-plan";
import { bundleItemsSchema } from "./pro";
import { reelLink, reelSnapshotSchema, verifiedBaseline } from "./reel-telemetry";

type Ctx = { userId: string };

async function requirePro(context: Ctx) {
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const { data } = await admin
    .from("user_wallets")
    .select("is_pro, is_suspended")
    .eq("user_id", context.userId)
    .maybeSingle();
  if (!data?.is_pro) throw new Error("Pro membership required");
  if (data.is_suspended) throw new Error("This account is suspended. Contact support.");
  return admin;
}

async function ownPanel(context: Ctx, panelId: string) {
  const admin = await requirePro(context);
  const { data } = await admin
    .from("panels")
    .select("*")
    .eq("id", panelId)
    .eq("user_id", context.userId)
    .eq("pro_owned", true)
    .maybeSingle();
  if (!data) throw new Error("Panel not found");
  const { decryptSecret } = await import("./crypto.server");
  return { admin, panel: data, key: await decryptSecret(data.api_key_ciphertext) };
}

export const addProPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        name: z.string().trim().min(1).max(60),
        apiUrl: z.string().trim().url().max(300),
        apiKey: z.string().trim().min(4).max(300),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePro(context);
    const { count } = await admin
      .from("panels")
      .select("id", { count: "exact", head: true })
      .eq("user_id", context.userId)
      .eq("pro_owned", true);
    if ((count ?? 0) >= 10) throw new Error("You can connect up to 10 panels");
    const api = await import("./panel-api.server");
    const { encryptSecret } = await import("./crypto.server");
    let found;
    try {
      found = await api.discoverPanel(data.apiUrl, data.apiKey);
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : "Connection failed" };
    }
    const { data: row, error } = await admin
      .from("panels")
      .insert({
        user_id: context.userId,
        pro_owned: true,
        name: data.name,
        api_url: data.apiUrl,
        api_key_ciphertext: await encryptSecret(data.apiKey),
        key_last4: data.apiKey.slice(-4),
        api_adapter: found.adapter,
        balance: Number.isFinite(found.balance.balance) ? found.balance.balance : null,
        currency: found.balance.currency,
        status: "ok",
      })
      .select("*")
      .single();
    if (error) throw new Error("Could not save this panel");
    try {
      const { syncPanelServices } = await import("./panel-sync.server");
      const services = await syncPanelServices(admin, row, data.apiKey);
      return { ok: true as const, services };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Sync failed";
      await admin.from("panels").update({ status: "error", last_error: msg }).eq("id", row.id);
      return { ok: false as const, error: `Saved, but service sync failed: ${msg}` };
    }
  });

export const syncProPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ panelId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, panel, key } = await ownPanel(context, data.panelId);
    try {
      const { syncPanelServices } = await import("./panel-sync.server");
      return { ok: true as const, services: await syncPanelServices(admin, panel, key) };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Sync failed";
      await admin.from("panels").update({ status: "error", last_error: msg }).eq("id", panel.id);
      return { ok: false as const, error: msg };
    }
  });

export const refreshProBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ panelId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, panel, key } = await ownPanel(context, data.panelId);
    const api = await import("./panel-api.server");
    const known = api.panelAdapterSchema.safeParse(panel.api_adapter);
    try {
      const b = await api.getBalance(panel.api_url, key, known.success ? known.data : undefined);
      await admin
        .from("panels")
        .update({ balance: Number.isFinite(b.balance) ? b.balance : null, currency: b.currency, status: "ok", last_error: null })
        .eq("id", panel.id);
      return { ok: true as const };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : "Balance check failed" };
    }
  });

export const deleteProPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ panelId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, panel } = await ownPanel(context, data.panelId);
    const { count } = await admin
      .from("task_metrics")
      .select("id, tasks!inner(status)", { count: "exact", head: true })
      .eq("panel_id", panel.id)
      .in("tasks.status", ["running", "paused", "approved"]);
    if ((count ?? 0) > 0) throw new Error("This panel is used by an active order. Cancel it first.");
    await admin.from("panel_services").delete().eq("panel_id", panel.id);
    const { error } = await admin.from("panels").delete().eq("id", panel.id);
    if (error) throw new Error("Could not remove this panel");
    return { ok: true };
  });

async function ownServices(admin: Awaited<ReturnType<typeof requirePro>>, userId: string, ids: string[]) {
  const { data, error } = await admin
    .from("panel_services")
    .select("id, panel_id, service_id, name, type, rate, min_qty, max_qty")
    .in("id", ids)
    .eq("user_id", userId)
    .eq("pro_owned", true);
  if (error) throw new Error("Unable to load your services");
  return data;
}

export const saveProBundle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(60),
        platform: z.string().trim().min(1).max(40),
        items: bundleItemsSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePro(context);
    if (new Set(data.items.map((i) => i.metric)).size !== data.items.length)
      throw new Error("Each engagement type can be added once");
    const ids = [...new Set(data.items.flatMap((i) => [i.serviceId, ...i.backupIds]))];
    const found = await ownServices(admin, context.userId, ids);
    if (found.length !== ids.length) throw new Error("Pick services from your own connected panels");
    const row = { user_id: context.userId, name: data.name, platform: data.platform, items: data.items, updated_at: new Date().toISOString() };
    const q = data.id
      ? admin.from("pro_bundles").update(row).eq("id", data.id).eq("user_id", context.userId)
      : admin.from("pro_bundles").insert(row);
    const { error } = await q;
    if (error) throw new Error("Could not save this bundle");
    return { ok: true };
  });

export const deleteProBundle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await requirePro(context);
    await admin.from("pro_bundles").delete().eq("id", data.id).eq("user_id", context.userId);
    return { ok: true };
  });

export const placeProOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        bundleId: z.string().uuid(),
        name: z.string().trim().min(1).max(80),
        link: z.string().trim().url().max(500),
        durationMin: z.number().int().min(30).max(60 * 24 * 30),
        curve: z.enum(STUDIO_CURVES),
        lines: z
          .array(
            z.object({
              metric: z.enum(METRIC_IDS),
              runs: z
                .array(z.object({ offsetMin: z.number().int().min(0), quantity: z.number().int().min(1) }))
                .min(1)
                .max(MAX_RUNS),
            }),
          )
          .min(1)
          .max(METRIC_IDS.length),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePro(context);
    const userId = context.userId;
    const { data: bundle } = await admin
      .from("pro_bundles")
      .select("items")
      .eq("id", data.bundleId)
      .eq("user_id", userId)
      .maybeSingle();
    const items = bundleItemsSchema.safeParse(bundle?.items);
    if (!items.success) throw new Error("Bundle not found");
    const services = await ownServices(
      admin,
      userId,
      items.data.flatMap((i) => [i.serviceId, ...i.backupIds]),
    );
    const plan = data.lines.map((l) => {
      const item = items.data.find((i) => i.metric === l.metric);
      const svc = services.find((s) => s.id === item?.serviceId);
      if (!item || !svc) throw new Error(`${l.metric} is not in this bundle`);
      const seen = new Set<number>();
      for (const r of l.runs) {
        if (r.quantity < svc.min_qty || r.quantity > svc.max_qty)
          throw new Error(`${l.metric}: each run must be between ${svc.min_qty} and ${svc.max_qty}`);
        if (r.offsetMin >= data.durationMin || seen.has(r.offsetMin))
          throw new Error(`${l.metric}: runs must start inside the window, one per minute`);
        seen.add(r.offsetMin);
      }
      const backups = item.backupIds.filter((id) => services.some((s) => s.id === id));
      return { ...l, svc, backups, total: l.runs.reduce((a, r) => a + r.quantity, 0) };
    });
    let baseline = null;
    const canonical = reelLink(data.link);
    if (canonical) {
      const { data: preview } = await admin.from("reel_preflights").select("snapshot")
        .eq("user_id", userId).eq("link", canonical).eq("status", "ready").maybeSingle();
      const parsed = reelSnapshotSchema.safeParse(preview?.snapshot);
      baseline = verifiedBaseline(parsed.success ? parsed.data : null, data.link, Date.now());
    }
    const startMs = Math.ceil((Date.now() + 60000) / 60000) * 60000;
    const { data: task, error } = await admin
      .from("tasks")
      .insert({
        user_id: userId,
        name: data.name,
        link: data.link,
        curve: data.curve,
        layers: [],
        start_at: new Date(startMs).toISOString(),
        duration_minutes: data.durationMin,
        status: "draft",
        source: "pro",
        price: null,
        plan_source: "pro",
        initial_views: baseline?.views ?? null,
        initial_likes: baseline?.likes ?? null,
        initial_count_at: baseline?.observedAt ?? null,
        telemetry_source: baseline ? "apify" : "provider",
      })
      .select("id")
      .single();
    if (error) throw new Error("Could not create the order");
    const drop = async () => {
      await admin.from("runs").delete().eq("task_id", task.id);
      await admin.from("task_metrics").delete().eq("task_id", task.id);
      await admin.from("tasks").delete().eq("id", task.id);
    };
    try {
      const { data: rows, error: mErr } = await admin
        .from("task_metrics")
        .insert(
          plan.map((l) => ({
            task_id: task.id,
            user_id: userId,
            metric: l.metric,
            panel_id: l.svc.panel_id,
            service_id: l.svc.service_id,
            service_name: l.svc.name,
            backup_service_ids: l.backups,
            total: l.total,
            runs_requested: l.runs.length,
            min_qty: l.svc.min_qty,
            max_qty: l.svc.max_qty,
          })),
        )
        .select("id, metric");
      if (mErr) throw new Error("Could not save the order");
      const { error: rErr } = await admin.from("runs").insert(
        plan.flatMap((l) => {
          const metricId = rows.find((m) => m.metric === l.metric)?.id ?? "";
          return l.runs
            .toSorted((a, b) => a.offsetMin - b.offsetMin)
            .map((r, i) => ({
              task_id: task.id,
              metric_id: metricId,
              user_id: userId,
              seq: i + 1,
              quantity: r.quantity,
              planned_at: new Date(startMs + r.offsetMin * 60000).toISOString(),
            }));
        }),
      );
      if (rErr) throw new Error("Could not save the order");
      const { error: sErr } = await admin
        .from("tasks")
        .update({ status: "running", approved_at: new Date().toISOString() })
        .eq("id", task.id);
      if (sErr) throw new Error("The order could not start");
    } catch (e) {
      await drop();
      throw e;
    }
    await admin.from("activity_log").insert({
      user_id: userId,
      task_id: task.id,
      kind: "task",
      message: `Pro order “${data.name}” started on your own panels`,
    });
    return { id: task.id };
  });
