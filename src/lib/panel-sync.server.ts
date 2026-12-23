export async function syncPanelServices(admin: typeof import("@/integrations/supabase/client.server").supabaseAdmin, panel: { id: string; user_id: string; api_url: string; name: string; pro_owned?: boolean }, key: string) {
  const api = await import("./panel-api.server");
  const { data: stored } = await admin.from("panels").select("api_adapter").eq("id", panel.id).single();
  const known = api.panelAdapterSchema.safeParse(stored?.api_adapter);
  const adapter = known.success ? known.data : (await api.discoverPanel(panel.api_url, key)).adapter;
  const balance = await api.getBalance(panel.api_url, key, adapter);
  const list = await api.getServices(panel.api_url, key, adapter);
  const { error: balanceError } = await admin.from("panels").update({ api_adapter: adapter, currency: balance.currency, balance: Number.isFinite(balance.balance) ? balance.balance : null }).eq("id", panel.id);
  if (balanceError) throw new Error(balanceError.message);
  const now = new Date().toISOString();
  for (let i = 0; i < list.length; i += 500) {
    const chunk = list.slice(i, i + 500).map((s) => ({
      panel_id: panel.id, user_id: panel.user_id, service_id: s.service, name: s.name, category: s.category, type: s.type,
      rate: s.rate, min_qty: s.min, max_qty: s.max, refill: s.refill, cancel: s.cancel, updated_at: now, pro_owned: panel.pro_owned ?? false,
    }));
    const { error } = await admin.from("panel_services").upsert(chunk, { onConflict: "panel_id,service_id" });
    if (error) throw new Error(error.message);
  }
  const { error: cleanupError } = await admin.from("panel_services").delete().eq("panel_id", panel.id).lt("updated_at", now);
  if (cleanupError) throw new Error(cleanupError.message);
  const { error: finishError } = await admin.from("panels").update({ last_synced_at: now, service_count: list.length, status: "ok", last_error: null }).eq("id", panel.id);
  if (finishError) throw new Error(finishError.message);
  return list.length;
}

