import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Eye, Heart, Radio, LoaderCircle, RefreshCw } from "lucide-react";
import { getReelPreflight, getIntegration } from "@/lib/integrations.functions";
import { reelLink, type ReelSnapshot } from "@/lib/reel-telemetry";
import { fmtNum } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { useNow } from "@/hooks/use-now";
export function ReelPreflight({ link, onSnapshot }: { link: string; onSnapshot?: (snapshot: ReelSnapshot | null) => void }) {
  const canonical = reelLink(link);
  const [requested, setRequested] = useState<{ link: string; started: number; refresh: boolean } | null>(null);
  const now = useNow(1000);
  const fetch = useServerFn(getReelPreflight);
  const get = useServerFn(getIntegration);
  const connection = useQuery({ queryKey: ["integration"], queryFn: () => get(), staleTime: 60000, enabled: !!canonical });
  const active = requested?.link === canonical;
  const elapsed = active && requested ? Math.max(0, Math.floor((now - requested.started) / 1000)) : 0;
  const result = useQuery({
    queryKey: ["reel-preflight", requested?.link, requested?.started],
    queryFn: () => fetch({ data: { link: requested?.link ?? "", refresh: requested?.refresh ?? false } }),
    enabled: !!requested && active && elapsed < 180,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 600000,
    refetchInterval: (q) => active && elapsed < 180 && q.state.data?.status === "pending" ? 3000 : false,
    refetchIntervalInBackground: false,
  });
  const snapshot = active ? result.data?.snapshot ?? null : null;
  useEffect(() => onSnapshot?.(snapshot), [snapshot, onSnapshot]);
  if (!canonical) return null;
  const busy = active && elapsed < 180 && (result.isFetching || result.data?.status === "pending");
  const disconnected = connection.data?.connected === false || result.data?.status === "disconnected";
  return (
    <section aria-label="Reel pre-flight" className="mt-4 overflow-hidden rounded-3xl border bg-muted/40 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="flex items-center gap-2 text-sm font-semibold"><Radio className="size-4 text-primary" /> Apify reel preview</h3><p className="mt-1 text-xs text-muted-foreground">Views, likes and caption before your order.</p></div>
        <Button type="button" size="sm" variant="outline" disabled={busy || disconnected || connection.isPending} onClick={() => setRequested({ link: canonical, started: Date.now(), refresh: !!requested })}>
          {busy ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : <RefreshCw className="size-4" />}{busy ? "Loading preview…" : snapshot ? "Refresh preview" : active ? "Retry preview" : "Load Preview"}
        </Button>
      </div>
      {disconnected ? <p className="mt-4 text-sm">Connect Apify to preview this reel. <Link to="/integrations" className="font-semibold text-primary">Connect Apify →</Link> Your order can continue without it.</p> : null}
      {busy && <div role="status" aria-live="polite" className="mt-4 flex items-center gap-3 rounded-2xl border bg-background/70 p-4"><LoaderCircle className="size-6 shrink-0 animate-spin text-primary motion-reduce:animate-none" /><div><p className="text-sm font-semibold">Fetching reel via Apify · {elapsed}s</p><p className="mt-1 text-xs text-muted-foreground">{elapsed >= 20 ? "Still processing. You can place your order while this finishes." : "Reading public reel data. This can take 15–20 seconds or longer."}</p></div></div>}
      {snapshot && <div className="mt-4 grid grid-cols-[80px_minmax(0,1fr)] gap-4">
        {snapshot.thumbnail ? <img src={snapshot.thumbnail} width={80} height={112} fetchPriority="high" referrerPolicy="no-referrer" alt="Reel thumbnail" className="h-28 w-20 rounded-xl object-cover" /> : <div className="h-28 w-20 rounded-xl bg-muted" aria-label="Thumbnail unavailable" />}
        <div className="min-w-0"><p className="font-semibold">{snapshot.creator ? `@${snapshot.creator}` : "Public reel"}</p><p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{snapshot.caption || "No caption available"}</p><p className="mt-3 flex flex-wrap items-center gap-2 text-xs"><Eye className="size-3" />{snapshot.views === null ? "Views unavailable" : fmtNum(snapshot.views)}<Heart className="size-3" />{snapshot.likes === null ? "Likes unavailable" : fmtNum(snapshot.likes)}</p><p className="mt-2 text-xs text-success">Verified snapshot · {new Date(snapshot.observedAt).toLocaleTimeString()}</p><p className="mt-1 text-xs text-muted-foreground">Locked only on placement if fresh. Includes organic activity.</p></div>
      </div>}
      {!busy && active && !snapshot && !disconnected && <p role="status" className="mt-4 text-xs text-muted-foreground">{elapsed >= 180 ? "Preview took too long. Retry later; your order can continue." : result.isError ? "Preview unavailable. Retry or continue with your order." : result.data?.message}</p>}
      {!active && !disconnected && <p className="mt-4 text-xs text-muted-foreground">Load the preview when you are ready. Fetching uses your Apify quota.</p>}
    </section>
  );
}
