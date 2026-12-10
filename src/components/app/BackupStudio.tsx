import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Search, ShieldCheck, LoaderCircle } from "lucide-react";
import { getBackupServices } from "@/lib/backup.functions";
import { saveServicePool } from "@/lib/pools.functions";
import { CUSTOMER_PLATFORMS } from "@/lib/platforms";
import { METRICS } from "@/lib/curves";
import { fmtMoney } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ServicePoolEditor } from "./ServicePoolEditor";
export function BackupStudio() {
  const [platform, setPlatform] = useState("instagram");
  const [metric, setMetric] = useState("views");
  const [quantity, setQuantity] = useState(200);
  const [priority, setPriority] = useState<"fast" | "retention" | "price">("fast");
  const [primaryId, setPrimaryId] = useState("");
  const get = useServerFn(getBackupServices);
  const save = useServerFn(saveServicePool);
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["backup-studio", platform, metric, quantity, priority], queryFn: () => get({ data: { platform, metric, quantity, priority } }), enabled: quantity > 0, retry: false });
  const data = query.data;
  const primary = data?.candidates.find((s) => s.id === primaryId);
  const mutation = useMutation({ mutationFn: async () => {
    const first = data?.recommended[0];
    if (!first || !data) throw new Error("No compatible recommendations");
    return save({ data: { retailId: first.id, members: data.recommended.map((s) => s.id) } });
  }, onSuccess: () => { toast.success("Primary and backups saved. Customer prices unchanged."); void qc.invalidateQueries({ queryKey: ["service-pool"] }); }, onError: (e) => toast.error(e.message) });
  return <div className="grid gap-8 p-5 sm:p-8">
    <section className="grid gap-4 border-b pb-6"><h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="size-5 text-primary" /> Backup services</h2><div className="grid gap-3 sm:grid-cols-4">
      <div className="grid gap-2"><Label>Platform</Label><Select value={platform} onValueChange={setPlatform}><SelectTrigger aria-label="Backup platform"><SelectValue /></SelectTrigger><SelectContent>{CUSTOMER_PLATFORMS.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></div>
      <div className="grid gap-2"><Label>Service type</Label><Select value={metric} onValueChange={setMetric}><SelectTrigger aria-label="Backup service type"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(METRICS).map(([id, m]) => <SelectItem key={id} value={id}>{m.label}</SelectItem>)}</SelectContent></Select></div>
      <div className="grid gap-2"><Label htmlFor="backup-qty">Quantity per run</Label><Input id="backup-qty" type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} /></div>
      <div className="grid gap-2"><Label>Priority</Label><Select value={priority} onValueChange={(v) => setPriority(v === "retention" || v === "price" ? v : "fast")}><SelectTrigger aria-label="Finder priority"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="fast">Fast start</SelectItem><SelectItem value="retention">Retention & refill</SelectItem><SelectItem value="price">Lowest cost</SelectItem></SelectContent></Select></div>
    </div><div className="flex flex-wrap items-center gap-3"><Select value={primaryId} onValueChange={setPrimaryId}><SelectTrigger className="w-full sm:max-w-lg" aria-label="Choose primary service"><SelectValue placeholder="Choose a primary service" /></SelectTrigger><SelectContent>{data?.candidates.map((s) => <SelectItem key={s.id} value={s.id}>{data.panels.find((p) => p.id === s.panel_id)?.name} · {s.name}</SelectItem>)}</SelectContent></Select>{primary && <ServicePoolEditor id={primary.id} name={primary.name} />}</div><p className="text-xs text-muted-foreground">Primary first → two retries on active-link rejection → Backup 1 → Backup 2 → waiting slot. Every new run starts with primary again. Retail price stays fixed.</p></section>
    <section className="grid gap-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-lg font-semibold"><Search className="size-5 text-primary" /> Best service finder</h2><Button variant="outline" disabled={query.isFetching} onClick={() => { void query.refetch(); }}>{query.isFetching ? <LoaderCircle className="size-4 animate-spin" /> : <Search />}Find best services</Button></div>
      <p className="text-xs text-muted-foreground">Ranks assigned services by batch limits, converted cost and provider claims. Start time, speed and non-drop labels are not guarantees; no paid test orders are placed.</p>
      {query.isPending && <p role="status" className="text-sm text-muted-foreground">Finding matching services…</p>}{query.isError && <p role="alert" className="text-sm text-destructive">{query.error.message}</p>}
      {data && !data.ranked.length && <p className="border-y py-6 text-sm text-muted-foreground">No priced services match. Assign platform and currency in Providers / Services & pricing, then sync.</p>}
      <div className="grid gap-4 lg:grid-cols-3">{data?.recommended.map((s, index) => <article key={s.id} className="min-w-0 rounded-lg border bg-card p-5"><p className="text-xs font-semibold uppercase text-primary">{index === 0 ? "Recommended primary" : `Backup ${index}`}</p><h3 className="mt-3 break-words font-semibold">{s.name}</h3><p className="mt-2 text-xs text-muted-foreground">{data.panels.find((p) => p.id === s.panel_id)?.name} · {s.min_qty}–{s.max_qty} per order</p><p className="mt-3 font-semibold">{s.costInr === null ? "Currency unavailable" : fmtMoney(s.costInr)} / 1k</p><p className="mt-2 text-xs text-muted-foreground">Start: {s.evidence.start ?? "Unknown"}</p><p className="mt-1 text-xs text-muted-foreground">{quantity} units: {s.evidence.minutes === null ? "No speed estimate available" : `~${Math.max(0.1, s.evidence.minutes).toFixed(1)} min after start, estimated from advertised speed`}</p><p className="mt-2 text-xs">{s.evidence.retentionClaim ? "Non-drop claimed · not verified" : "Retention unknown"}{s.refill ? " · Refill available" : ""}</p></article>)}</div>
      {!!data?.recommended.length && <Button className="justify-self-start" disabled={mutation.isPending} onClick={() => mutation.mutate()}><ShieldCheck />{mutation.isPending ? "Saving…" : "Save recommended primary & backups"}</Button>}
      {data?.capped && <p className="text-xs text-warning">Showing the cheapest 2,000 matching services. Narrow your filters.</p>}
    </section>
    <section className="min-w-0 border-t pt-6"><h2 className="text-lg font-semibold">Recent dispatch activity</h2><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="py-3">Order / run</th><th>Quantity</th><th>Status</th><th>Dispatch / waiting</th></tr></thead><tbody>{data?.runs.map((r) => <tr key={r.id} className="border-b"><td className="py-3 pr-3">{r.tasks.name} · #{r.seq}</td><td>{r.quantity}</td><td>{r.status}</td><td className="max-w-md break-words py-3 text-xs">{r.dispatch_panel_id ? `${data.panels.find((p) => p.id === r.dispatch_panel_id)?.name ?? "Provider"} · Service ${r.dispatch_service_id}` : r.error ?? "Awaiting schedule"}</td></tr>)}</tbody></table>{data && !data.runs.length && <p className="py-5 text-sm text-muted-foreground">No runs yet.</p>}</div></section>
  </div>;
}
