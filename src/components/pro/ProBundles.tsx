import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Package, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteProBundle, saveProBundle } from "@/lib/pro.functions";
import { proKeys, useProBundles, useProServices, useProPanels } from "@/hooks/use-pro";
import { METRICS, type MetricId } from "@/lib/curves";
import type { BundleItem } from "@/lib/pro";
import { CUSTOMER_PLATFORMS, detectPlatform } from "@/lib/platforms";

export const BUNDLE_METRICS = ["views", "likes", "comments", "shares", "saves", "reposts"] as const satisfies readonly MetricId[];
const WORD: Record<(typeof BUNDLE_METRICS)[number], RegExp> = { views: /view|play/i, likes: /like/i, comments: /comment/i, shares: /share/i, saves: /save/i, reposts: /repost/i };
type Slot = { serviceId: string; b1: string; b2: string };
const empty = (): Record<string, Slot> => Object.fromEntries(BUNDLE_METRICS.map((m) => [m, { serviceId: "", b1: "", b2: "" }]));

export function ProBundles() {
  const qc = useQueryClient();
  const { data: services = [] } = useProServices();
  const { data: bundles = [] } = useProBundles();
  const { data: panels = [] } = useProPanels();
  const [name, setName] = useState("");
  const [panelId, setPanelId] = useState("");
  const [platform, setPlatform] = useState("instagram");
  const [search, setSearch] = useState("");
  const [slots, setSlots] = useState(empty);
  const save = useServerFn(saveProBundle), del = useServerFn(deleteProBundle);
  const items: BundleItem[] = BUNDLE_METRICS.flatMap((m) => {
    const s = slots[m];
    if (!s?.serviceId) return [];
    return [{ metric: m, serviceId: s.serviceId, backupIds: [s.b1, s.b2].filter((id) => id && id !== s.serviceId) }];
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: proKeys.bundles });
  const saveM = useMutation({ mutationFn: () => save({ data: { name, platform, items } }), onSuccess: () => { toast.success("Bundle saved"); setName(""); setSlots(empty()); refresh(); }, onError: (e) => toast.error(e.message) });
  const delM = useMutation({ mutationFn: (id: string) => del({ data: { id } }), onSuccess: refresh, onError: (e) => toast.error(e.message) });
  const label = (id: string) => services.find((s) => s.id === id)?.name ?? "Missing service";
  if (!services.length) return <p className="text-sm text-muted-foreground">Connect a panel in the API tab first; its services appear here.</p>;
  return (
    <div className="space-y-5">
      <div className="glass-surface space-y-4 p-4">
        <div><Label htmlFor="bn">Bundle name</Label><Input id="bn" value={name} onChange={(e) => setName(e.target.value)} placeholder="Reel boost" /></div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div><Label htmlFor="bpanel">Panel filter</Label><select id="bpanel" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={panelId} onChange={(e) => setPanelId(e.target.value)}><option value="">All my panels</option>{panels.map((panel) => <option key={panel.id} value={panel.id}>{panel.name}</option>)}</select></div>
          <div><Label htmlFor="bplatform">Platform</Label><select id="bplatform" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={platform} onChange={(e) => { setPlatform(e.target.value); setSlots(empty()); }}>{CUSTOMER_PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div><Label htmlFor="bsearch">Find service</Label><Input id="bsearch" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Service name or ID" /></div>
        </div>
        {BUNDLE_METRICS.map((m) => {
          const list = services.filter((s) => (!panelId || s.panel_id === panelId) && detectPlatform(s.name).id === platform && WORD[m].test(`${s.name} ${s.type ?? ""}`) && `${s.name} ${s.service_id}`.toLowerCase().includes(search.toLowerCase()));
          const s = slots[m] ?? { serviceId: "", b1: "", b2: "" };
          const pick = (k: keyof Slot, v: string) => setSlots({ ...slots, [m]: { ...s, [k]: v } });
          return (
            <div key={m} className="grid gap-2 md:grid-cols-[7rem_1fr_1fr_1fr] md:items-center">
              <p className="text-sm font-semibold">{METRICS[m].label}</p>
              {(["serviceId", "b1", "b2"] as const).map((k) => (
                <select key={k} aria-label={`${METRICS[m].label} ${k === "serviceId" ? "service" : k === "b1" ? "backup 1" : "backup 2"}`} className="h-9 rounded-md border bg-background px-2 text-sm" value={s[k]} disabled={k !== "serviceId" && !s.serviceId} onChange={(e) => pick(k, e.target.value)}>
                  <option value="">{k === "serviceId" ? "Not in bundle" : k === "b1" ? "Backup 1 (optional)" : "Backup 2 (optional)"}</option>
                  {[...list.slice(0, 400), ...services.filter((x) => x.id === s[k] && !list.slice(0, 400).some((v) => v.id === x.id))].map((x) => <option key={x.id} value={x.id}>#{x.service_id} · {panels.find((p) => p.id === x.panel_id)?.name} · {x.name} · {x.rate} {panels.find((p) => p.id === x.panel_id)?.currency ?? ""}/1k</option>)}
                </select>
              ))}
            </div>
          );
        })}
        <Button disabled={!name.trim() || !items.length || saveM.isPending} onClick={() => saveM.mutate()}><Package /> {saveM.isPending ? "Saving…" : "Save bundle"}</Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {bundles.map((b) => (
          <div key={b.id} className="glass-surface p-4">
            <div className="flex items-center justify-between"><p className="font-semibold">{b.name}</p><Button size="icon-sm" variant="ghost" aria-label={`Delete ${b.name}`} onClick={() => delM.mutate(b.id)}><Trash2 /></Button></div>
            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">{b.items.map((i) => <li key={i.metric}><span className="font-semibold text-foreground">{METRICS[i.metric].label}:</span> {label(i.serviceId)}{i.backupIds.length ? ` · ${i.backupIds.length} backup${i.backupIds.length > 1 ? "s" : ""}` : ""}</li>)}</ul>
          </div>
        ))}
      </div>
    </div>
  );
}
