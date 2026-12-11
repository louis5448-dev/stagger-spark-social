import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate } from "@tanstack/react-router";
import { Rocket, CheckCircle2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { placeProOrder } from "@/lib/pro.functions";
import { useProBundles, useProServices, useProPanels } from "@/hooks/use-pro";
import { CURVES, METRICS } from "@/lib/curves";
import { STUDIO_CURVES, autoRuns } from "@/lib/order-plan";
import { detectPlatform } from "@/lib/platforms";
import { providerCost } from "@/lib/pro";
import { ReelPreflight } from "@/components/order/ReelPreflight";
import { useCurrency } from "@/hooks/use-currency";

const nowMs = () => Date.now();

export function ProOrder() {
  const navigate = useNavigate();
  const { data: bundles = [] } = useProBundles();
  const { data: services = [] } = useProServices();
  const { data: panels = [] } = useProPanels();
  const { convert } = useCurrency();
  const [bundleId, setBundleId] = useState("");
  const [link, setLink] = useState("");
  const [hours, setHours] = useState(6);
  const [curve, setCurve] = useState<(typeof STUDIO_CURVES)[number]>("natural_decay");
  const [qty, setQty] = useState<Record<string, number>>({});
  const bundle = bundles.find((b) => b.id === bundleId);
  const linkOk = URL.canParse(link) && /^https?:/.test(link);
  const platform = linkOk ? detectPlatform(link) : null;
  const lines = (bundle?.items ?? []).map((i) => ({ item: i, svc: services.find((s) => s.id === i.serviceId), total: qty[i.metric] ?? 0 }));
  const costs = panels.flatMap((panel) => {
    const selected = lines.filter((line) => line.svc?.panel_id === panel.id && line.total > 0);
    return selected.length ? [{ panel, amount: selected.reduce((sum, line) => sum + (line.svc ? providerCost(line.total, line.svc.rate) : 0), 0) }] : [];
  });
  const inrCosts = costs.map((cost) => convert(cost.amount, cost.panel.currency));
  const totalInr = inrCosts.every((cost) => cost !== null) ? inrCosts.reduce<number>((sum, cost) => sum + (cost ?? 0), 0) : null;
  const place = useServerFn(placeProOrder);
  const m = useMutation({
    mutationFn: () => {
      const durationMin = Math.round(hours * 60);
      const startMs = nowMs();
      const planned = lines.filter((l) => l.total > 0 && l.svc).map((l) => {
        const svc = l.svc;
        if (!svc) throw new Error("A bundle service is missing");
        const runs = Math.min(200, Math.max(1, Math.ceil(l.total / Math.max(svc.min_qty, Math.ceil(l.total / 24)))));
        const r = autoRuns({ metric: l.item.metric, total: l.total, runs, min: svc.min_qty, max: svc.max_qty, durationMin, curve, startMs, seed: startMs % 9973, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
        if (r.error) throw new Error(`${METRICS[l.item.metric].label}: ${r.error}`);
        return { metric: l.item.metric, runs: r.runs };
      });
      if (!planned.length) throw new Error("Enter a quantity for at least one engagement type");
      return place({ data: { bundleId, name: `${bundle?.name ?? "Pro"} · ${new Date(startMs).toLocaleString()}`, link: link.trim(), durationMin, curve, lines: planned } });
    },
    onSuccess: (r) => { toast.success("Pro order started"); void navigate({ to: "/tasks/$taskId", params: { taskId: r.id } }); },
    onError: (e) => toast.error(e.message),
  });
  if (!bundles.length) return <p className="text-sm text-muted-foreground">Save a bundle first, then place orders with it here.</p>;
  return (
    <div className="glass-surface space-y-4 p-4">
      <div>
        <Label htmlFor="pl">Post or reel link</Label>
        <Input id="pl" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.instagram.com/reel/…" />
        {link && <p className={`mt-1 flex items-center gap-1 text-xs ${linkOk ? "text-emerald-500" : "text-destructive"}`}>{linkOk ? <CheckCircle2 className="size-3.5" /> : <AlertTriangle className="size-3.5" />}{linkOk ? `${platform?.name ?? "Link"} detected` : "Enter a full link starting with https://"}</p>}
      </div>
      {platform?.id === "instagram" && <ReelPreflight link={link} />}
      <div className="grid gap-3 md:grid-cols-3">
        <div><Label htmlFor="pb">Bundle</Label><select id="pb" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={bundleId} onChange={(e) => setBundleId(e.target.value)}><option value="">Choose a bundle</option>{bundles.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
        <div><Label htmlFor="pc">Pacing</Label><select id="pc" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={curve} onChange={(e) => { const c = STUDIO_CURVES.find((x) => x === e.target.value); if (c) setCurve(c); }}>{STUDIO_CURVES.map((c) => <option key={c} value={c}>{CURVES[c].label}</option>)}</select></div>
        <div><Label htmlFor="ph">Spread over (hours)</Label><Input id="ph" type="number" min={1} max={720} value={hours} onChange={(e) => setHours(Math.max(1, Number(e.target.value) || 1))} /></div>
      </div>
      {lines.map((l) => (
        <div key={l.item.metric} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3">
          <p className="text-sm font-semibold">{METRICS[l.item.metric].label}</p>
          <Input type="number" min={0} aria-label={`${METRICS[l.item.metric].label} quantity`} placeholder={l.svc ? `min ${l.svc.min_qty}` : "Service missing"} value={qty[l.item.metric] ?? ""} onChange={(e) => setQty({ ...qty, [l.item.metric]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
          <p className="num text-xs text-muted-foreground">{l.svc ? providerCost(l.total, l.svc.rate) : "—"}</p>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <div className="text-sm"><p>Estimated panel cost: <span className="num font-bold">{totalInr === null ? "INR rate unavailable" : `₹${totalInr.toFixed(2)}`}</span></p>
          {costs.map(({ panel, amount }) => <p key={panel.id} className="text-xs text-muted-foreground">{panel.name}: {amount.toFixed(4)} {panel.currency ?? "currency unavailable"}</p>)}
          <p className="text-xs text-muted-foreground">Charged by your own panels, not your Staggerly wallet. Backups may have different provider rates.</p></div>
        <Button disabled={!bundle || !linkOk || m.isPending} onClick={() => m.mutate()}><Rocket /> {m.isPending ? "Starting…" : "Start order"}</Button>
      </div>
    </div>
  );
}
