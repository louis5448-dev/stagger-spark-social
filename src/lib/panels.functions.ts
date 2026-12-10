import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const panelInput = z.object({
  name: z.string().trim().min(1).max(60),
  apiUrl: z
    .string()
    .trim()
    .url()
    .max(300)
    .refine((u) => u.startsWith("https://") || u.startsWith("http://"), "Must be http(s)"),
  apiKey: z.string().trim().min(4).max(300),
});

async function requirePanelAdmin(context: {
  supabase: typeof import("@/integrations/supabase/client").supabase;
  userId: string;
}) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || data !== true) throw new Error("Admin access required");
}

export const addPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => panelInput.parse(d))
  .handler(async ({ data, context }) => {
    await requirePanelAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { encryptSecret } = await import("./crypto.server");
    const { data: row, error } = await supabaseAdmin
      .from("panels")
      .insert({
        user_id: context.userId,
        name: data.name,
        api_url: data.apiUrl,
        api_key_ciphertext: await encryptSecret(data.apiKey),
        key_last4: data.apiKey.slice(-4),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    await supabaseAdmin
      .from("activity_log")
      .insert({ user_id: context.userId, kind: "panel", message: `Panel “${data.name}” added` });
    return { id: row.id };
  });

async function loadPanel(userId: string, panelId: string, isAdmin: boolean) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  let query = supabaseAdmin.from("panels").select("*").eq("id", panelId);
  if (!isAdmin) query = query.eq("user_id", userId);
  const { data, error } = await query.maybeSingle();
  if (error || !data) throw new Error("Panel not found");
  const { decryptSecret } = await import("./crypto.server");
  return { panel: data, key: await decryptSecret(data.api_key_ciphertext), admin: supabaseAdmin };
}

export const testPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ panelId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePanelAdmin(context);
    const { panel, key, admin } = await loadPanel(context.userId, data.panelId, true);
    const api = await import("./panel-api.server");
    try {
      const { balance: bal, adapter } = await api.discoverPanel(panel.api_url, key);
      const services = await api.getServices(panel.api_url, key, adapter);
      await admin
        .from("panels")
        .update({
          status: "ok",
          last_error: null,
          balance: Number.isFinite(bal.balance) ? bal.balance : null,
          currency: bal.currency,
          api_adapter: adapter,
        })
        .eq("id", panel.id);
      return {
        ok: true as const,
        balance: bal.balance,
        currency: bal.currency,
        services: services.length,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      await admin.from("panels").update({ status: "error", last_error: msg }).eq("id", panel.id);
      return { ok: false as const, error: msg };
    }
  });

export const syncPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ panelId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePanelAdmin(context);
    const { panel, key, admin } = await loadPanel(context.userId, data.panelId, true);
    try {
      const { syncPanelServices } = await import("./panel-sync.server");
      const count = await syncPanelServices(admin, panel, key);
      await admin
        .from("activity_log")
        .insert({
          user_id: context.userId,
          kind: "sync",
          message: `Synced ${count} services from ${panel.name}`,
        });
      return { ok: true as const, count };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Sync failed";
      await admin.from("panels").update({ status: "error", last_error: msg }).eq("id", panel.id);
      await admin
        .from("activity_log")
        .insert({
          user_id: context.userId,
          kind: "sync",
          level: "error",
          message: `Sync failed for ${panel.name}: ${msg}`,
          notify: true,
        });
      return { ok: false as const, error: msg };
    }
  });

export const deletePanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ panelId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePanelAdmin(context);
    const { count } = await context.supabase
      .from("task_metrics")
      .select("id, tasks!inner(status)", { count: "exact", head: true })
      .eq("panel_id", data.panelId)
      .in("tasks.status", ["running", "paused", "approved"]);
    if ((count ?? 0) > 0)
      throw new Error("This panel is used by an active task. Cancel that task first.");
    const { error } = await context.supabase.from("panels").delete().eq("id", data.panelId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
