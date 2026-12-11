import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { MessageSquare, Plus, PanelLeftClose, PanelLeftOpen, Trash2, Pause, Play } from "lucide-react";
import { toast } from "sonner";
import { copilotThreadsOptions } from "@/lib/copilot-chat";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ProBadge } from "@/components/pro/ProUpgrade";
import { useWallet } from "@/hooks/use-data";

export const Route = createFileRoute("/_authenticated/copilot")({
  loader: ({ context }) => context.queryClient.ensureQueryData(copilotThreadsOptions),
  component: CopilotLayout,
});

function CopilotLayout() {
  const { data: threads } = useSuspenseQuery(copilotThreadsOptions);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [show, setShow] = useState(false);
  const [motion, setMotion] = useState(true);
  const { data: wallet } = useWallet();
  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("copilot_threads").delete().eq("id", id);
      if (error) throw new Error("Unable to delete this chat.");
      return id;
    },
    onSuccess: (id) => { void qc.invalidateQueries({ queryKey: ["copilot-threads"] }); if (path.endsWith(id)) void navigate({ to: "/copilot" }); },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="copilot-studio relative isolate flex min-h-[700px] flex-col md:h-dvh md:min-h-0" data-motion={motion ? "on" : "off"}>
      <div className="copilot-atmosphere" aria-hidden="true"><span /><span /><span /></div>
      <header className="copilot-header relative z-10 flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3"><Button variant="ghost" size="icon" title={show ? "Hide chats" : "Show chats"} aria-label={show ? "Hide chats" : "Show chats"} onClick={() => setShow(!show)} className="lg:hidden">{show ? <PanelLeftClose /> : <PanelLeftOpen />}</Button><div><p className="flex items-center gap-2 text-sm font-semibold">Staggerly AI Copilot{wallet?.pro && <ProBadge />}</p><p className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="copilot-live-dot" /> Growth, with intention</p></div></div>
        <div className="flex shrink-0 items-center gap-1.5"><Button variant="ghost" size="icon-sm" aria-label={motion ? "Pause visual effects" : "Play visual effects"} title={motion ? "Pause visual effects" : "Play visual effects"} onClick={() => setMotion(!motion)}>{motion ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}</Button><Button variant="outline" size="sm" asChild><Link to="/copilot" onClick={() => setShow(false)}><Plus /> New chat</Link></Button></div>
      </header>
      <div className="relative z-10 flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className={`${show ? "flex" : "hidden lg:flex"} copilot-history max-h-64 shrink-0 flex-col overflow-auto border-b border-border p-4 lg:max-h-none lg:w-52 lg:border-r lg:border-b-0`}>
          <p className="mb-3 text-[10px] font-semibold uppercase text-muted-foreground">Your conversations</p>
          {!threads.length && <p className="py-4 text-xs text-muted-foreground">No chats yet.</p>}
          <nav aria-label="Copilot chats" className="space-y-1">
            {threads.map((t) => <div key={t.id} className="group flex min-w-0 items-center gap-1 rounded-lg hover:bg-accent">
              <Link to="/copilot/$threadId" params={{ threadId: t.id }} onClick={() => setShow(false)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2.5 text-xs text-muted-foreground" activeProps={{ className: "!bg-accent !text-foreground" }}><MessageSquare className="size-3.5 shrink-0" /><span className="truncate">{t.title}</span></Link>
              <Button variant="ghost" size="icon-sm" title="Delete chat" aria-label={`Delete ${t.title}`} disabled={del.isPending} onClick={() => { if (window.confirm(`Delete “${t.title}” and all its messages?`)) del.mutate(t.id); }} className="shrink-0 text-muted-foreground lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"><Trash2 className="size-3" /></Button>
            </div>)}
          </nav>
        </aside>
        <Outlet />
      </div>
    </div>
  );
}
