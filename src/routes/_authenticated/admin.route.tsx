import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import { LayoutDashboard, PlugZap, Tags, ListOrdered, Users, Settings2, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const ADMIN_NAV = [
  { to: "/admin", label: "Overview", icon: LayoutDashboard },
  { to: "/admin/providers", label: "Providers", icon: PlugZap },
  { to: "/admin/services", label: "Services & pricing", icon: Tags },
  { to: "/admin/backups", label: "Backup services", icon: ShieldCheck },
  { to: "/admin/orders", label: "Orders", icon: ListOrdered },
  { to: "/admin/customers", label: "Customers", icon: Users },
  { to: "/admin/deposits", label: "Deposits", icon: ListOrdered },
  { to: "/admin/affiliates", label: "Affiliates & payouts", icon: Users },
  { to: "/admin/settings", label: "Settings", icon: Settings2 },
] as const;

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: async () => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw redirect({ to: "/auth" });
    const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: userData.user.id, _role: "admin" });
    if (isAdmin !== true) throw redirect({ to: "/dashboard" });
  },
  component: AdminLayout,
});

function AdminLayout() {
  return (
    <div className="min-h-screen">
      <div className="border-b bg-card/40 px-5 pb-0 pt-5 backdrop-blur-xl sm:px-8">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/15 text-primary"><ShieldCheck className="size-5" /></span>
          <div><p className="text-sm font-bold">Admin control</p><p className="text-xs text-muted-foreground">Business, catalog and delivery operations</p></div>
        </div>
        <nav className="mt-5 flex gap-1 overflow-x-auto" aria-label="Admin sections">
          {ADMIN_NAV.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} activeOptions={{ exact: to === "/admin" }} className="flex shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground" activeProps={{ className: "!border-primary !text-foreground" }}>
              <Icon className="size-3.5" />{label}
            </Link>
          ))}
        </nav>
      </div>
      <Outlet />
    </div>
  );
}
