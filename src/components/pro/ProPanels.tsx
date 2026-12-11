import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, Trash2, Wallet, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addProPanel, deleteProPanel, refreshProBalance, syncProPanel } from "@/lib/pro.functions";
import { proKeys, useProPanels } from "@/hooks/use-pro";
import { ago } from "@/lib/format";

const onErr = (e: Error) => toast.error(e.message);

export function ProBalances() {
  const { data = [] } = useProPanels();
  if (!data.length) return <p className="text-sm text-muted-foreground">No panels connected yet. Add one in the API tab.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {data.map((p) => (
        <div key={p.id} className="glass-surface p-4">
          <div className="flex items-center justify-between gap-2"><p className="truncate font-semibold">{p.name}</p><span className={p.status === "ok" ? "text-xs text-emerald-500" : "text-xs text-destructive"}>{p.status === "ok" ? "Connected" : "Needs attention"}</span></div>
          <p className="num mt-2 flex items-center gap-2 text-2xl font-bold"><Wallet className="size-5 text-amber-500" />{p.balance ?? "—"} <span className="text-sm font-normal text-muted-foreground">{p.currency ?? ""}</span></p>
          <p className="mt-1 text-xs text-muted-foreground">{p.service_count ?? 0} services{p.last_synced_at ? ` · synced ${ago(p.last_synced_at)}` : ""}</p>
        </div>
      ))}
    </div>
  );
}

export function ProPanels() {
  const qc = useQueryClient();
  const { data = [] } = useProPanels();
  const [form, setForm] = useState({ name: "", apiUrl: "", apiKey: "" });
  const add = useServerFn(addProPanel), sync = useServerFn(syncProPanel), bal = useServerFn(refreshProBalance), del = useServerFn(deleteProPanel);
  const refresh = () => { void qc.invalidateQueries({ queryKey: proKeys.panels }); void qc.invalidateQueries({ queryKey: proKeys.services }); };
  const addM = useMutation({ mutationFn: async () => {
    const result = await add({ data: form });
    refresh();
    if (!result.ok) throw new Error(result.error);
    return result;
  }, onSuccess: () => { toast.success("Panel connected and services synced"); setForm({ name: "", apiUrl: "", apiKey: "" }); refresh(); }, onError: onErr });
  const act = useMutation({
    mutationFn: async (v: { kind: "sync" | "balance" | "delete"; panelId: string }) => {
      const d = { data: { panelId: v.panelId } };
      const r: { ok: boolean; error?: string } = v.kind === "sync" ? await sync(d) : v.kind === "balance" ? await bal(d) : await del(d);
      if (!r.ok) throw new Error(r.error ?? "That did not work");
    },
    onSuccess: refresh,
    onError: onErr,
  });
  return (
    <div className="space-y-5">
      <form className="glass-surface grid gap-3 p-4 md:grid-cols-[1fr_1.4fr_1.4fr_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); addM.mutate(); }}>
        <div><Label htmlFor="pn">Panel name</Label><Input id="pn" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="My panel" /></div>
        <div><Label htmlFor="pu">API URL</Label><Input id="pu" value={form.apiUrl} onChange={(e) => setForm({ ...form, apiUrl: e.target.value })} placeholder="https://panel.com/api/v2" /></div>
        <div><Label htmlFor="pk">API key</Label><Input id="pk" type="password" autoComplete="off" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} /></div>
        <Button type="submit" disabled={addM.isPending || !form.name || !form.apiUrl || !form.apiKey}><Plus /> {addM.isPending ? "Connecting…" : "Connect"}</Button>
      </form>
      <div className="divide-y rounded-2xl border">
        {data.length === 0 && <p className="p-4 text-sm text-muted-foreground">Connect your first panel. v1, v2 and v3 style APIs are detected automatically.</p>}
        {data.map((p) => (
          <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
            <div className="min-w-0"><p className="truncate font-semibold">{p.name}</p><p className="truncate text-xs text-muted-foreground">{p.api_url} · key ••••{p.key_last4} · {p.service_count ?? 0} services</p>{p.last_error && <p className="text-xs text-destructive">{p.last_error}</p>}</div>
            <div className="flex shrink-0 flex-wrap justify-end gap-1">
              <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ kind: "balance", panelId: p.id })}><Wallet /> Balance</Button>
              <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ kind: "sync", panelId: p.id })}><RefreshCw /> Sync</Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Remove ${p.name}`} disabled={act.isPending} onClick={() => act.mutate({ kind: "delete", panelId: p.id })}><Trash2 /></Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
