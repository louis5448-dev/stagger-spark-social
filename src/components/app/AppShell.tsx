import { useServerFn } from "@tanstack/react-start";
import { markDeliveryLogsRead } from "@/lib/delivery.functions";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  LayoutDashboard,
  ListChecks,
  PlusCircle,
  Boxes,
  ScrollText,
  Settings,
  Bell,
  LogOut,
  ShieldCheck,
  Wallet,
  Sparkles,
  LifeBuoy,
  Cable,
  Users,
} from "lucide-react";
import { WalletPill } from "./WalletPill";
import { ProSidebarEntry } from "@/components/pro/ProUpgrade";
import { Logo } from "./Logo";
import { OpticalAtmosphere } from "./OpticalAtmosphere";
import { supabase } from "@/integrations/supabase/client";
import { useNotifications, qk } from "@/hooks/use-data";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useAdmin } from "@/hooks/use-admin";
import { ReferralClaim } from "./ReferralClaim";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/order", label: "New Order", icon: PlusCircle },
  { to: "/copilot", label: "Staggerly AI Copilot", icon: Sparkles },
  { to: "/integrations", label: "Integrations", icon: Cable },
  { to: "/tasks", label: "Orders", icon: ListChecks },
  { to: "/wallet", label: "Wallet", icon: Wallet },
  { to: "/affiliates", label: "Affiliates", icon: Users },
  { to: "/services", label: "Services", icon: Boxes },
  { to: "/logs", label: "Logs", icon: ScrollText },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/support", label: "Support", icon: LifeBuoy },
] as const;

function Notifications() {
  const { data = [] } = useNotifications();
  const qc = useQueryClient();
  const unread = data.filter((n) => !n.read);
  const mark = useServerFn(markDeliveryLogsRead);
  const markRead = useMutation({
    mutationFn: () => mark({ data: { ids: unread.map((n) => n.id) } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
  return (
    <Popover
      onOpenChange={(o) => {
        if (!o && unread.length) markRead.mutate();
      }}
    >
      <PopoverTrigger
        aria-label={`Alerts${unread.length ? `, ${unread.length} unread` : ""}`}
        className="relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      >
        <Bell className="size-4" /> Alerts
        {unread.length > 0 && (
          <span className="ml-auto rounded-full bg-live px-1.5 text-[11px] font-bold text-sidebar">
            {unread.length}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent side="right" align="end" className="w-96 p-0">
        <div className="border-b px-4 py-3 text-sm font-semibold">Alerts</div>
        <div className="max-h-96 overflow-auto">
          {data.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              No alerts. Pauses, failures and finished tasks show up here.
            </p>
          )}
          {data.map((n) => (
            <div
              key={n.id}
              className={cn("border-b px-4 py-3 text-sm last:border-0", !n.read && "bg-accent/40")}
            >
              <p className={cn(n.level === "error" && "text-destructive")}>{n.message}</p>
              <p className="mt-1 text-xs text-muted-foreground">{ago(n.created_at)}</p>
              {n.task_id && (
                <Link
                  to="/tasks/$taskId"
                  params={{ taskId: n.task_id }}
                  className="mt-1 inline-block text-xs font-semibold text-primary"
                >
                  Open task
                </Link>
              )}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function AppShell({ children, email }: { children: ReactNode; email: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: isAdmin } = useAdmin();
  const adminPage = useRouterState({ select: (s) => s.location.pathname.startsWith("/admin") });
  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    void navigate({ to: "/auth", replace: true });
  }
  return (
    <div
      className={cn(
        "app-premium flex min-h-screen flex-col bg-background text-foreground md:flex-row",
        adminPage ? "optical-shell optical-workspace" : "customer-workspace",
      )}
    >
      {adminPage && <OpticalAtmosphere />}
      <ReferralClaim />
      <aside className="sticky top-0 z-20 flex shrink-0 flex-col border-b border-sidebar-border bg-sidebar px-3 py-4 text-sidebar-primary backdrop-blur-xl md:h-screen md:w-[220px] md:border-r md:border-b-0 md:py-6">
        <div className="flex items-center justify-between">
          <Link to="/dashboard" className="px-2">
            <Logo />
          </Link>
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={signOut}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut />
          </Button>
        </div>
        <WalletPill />
        <ProSidebarEntry />
        <nav className="mt-3 flex gap-1 overflow-x-auto md:mt-4 md:flex-col">
          {NAV.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: to === "/tasks" }}
              className="flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              activeProps={{ className: "!bg-sidebar-accent !text-primary font-semibold" }}
            >
              <Icon
                className={
                  to === "/copilot" || to === "/integrations"
                    ? "copilot-nav-spark size-4 shrink-0"
                    : "size-4 shrink-0"
                }
              />{" "}
              <span className="md:whitespace-normal">{label}</span>
            </Link>
          ))}
          {isAdmin && (
            <Link
              to="/admin"
              className="flex shrink-0 items-center gap-3 rounded-lg border border-primary/20 bg-primary/10 px-3 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/20"
              activeProps={{ className: "!bg-primary !text-primary-foreground" }}
            >
              <ShieldCheck className="size-4" /> Admin
            </Link>
          )}
        </nav>
        <div className="mt-auto flex flex-col gap-1">
          <Notifications />
          <div
            className="mt-2 hidden truncate px-3 text-xs text-sidebar-foreground/70 md:block"
            title={email}
          >
            {email}
          </div>
          <Button
            variant="ghost"
            onClick={signOut}
            className="hidden justify-start gap-3 text-sidebar-foreground md:flex"
          >
            <LogOut className="size-4" /> Sign out
          </Button>
        </div>
      </aside>
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
