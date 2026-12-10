import { z } from "zod";
import { matchesOrderCategory, ORDER_CATEGORIES } from "@/lib/order-category";
import { useNow } from "@/hooks/use-now";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Wallet,
  ArrowUpRight,
  ArrowRight,
  Plus,
  Activity,
  CheckCircle2,
  Clock3,
  AlertTriangle,
  PackageOpen,
  Layers3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/app/StatusBadge";
import { PlatformIcon } from "@/components/app/PlatformIcon";
import { supabase } from "@/integrations/supabase/client";
import { useTasks, useNotifications } from "@/hooks/use-data";
import { detectPlatform } from "@/lib/platforms";
import { ago, fmtNum } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/dashboard")({
  validateSearch: z.object({ category: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Your workspace — Staggerly" },
      {
        name: "description",
        content:
          "Follow your social orders, scheduled activity and submission history in your Staggerly workspace.",
      },
      { property: "og:title", content: "Your workspace — Staggerly" },
      {
        property: "og:description",
        content:
          "Follow your social orders, scheduled activity and submission history in your Staggerly workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { data: tasks = [] } = useTasks();
  const { data: alerts = [] } = useNotifications();
  const [days, setDays] = useState(7);
  const [series, setSeries] = useState<"orders" | "volume">("orders");
  const now = useNow(60000);
  const search = Route.useSearch();
  const category = ORDER_CATEGORIES.includes(search.category ?? "") ? search.category ?? "all" : "all";
  const shown = tasks.filter((task) => matchesOrderCategory(task, category, now));
  const hourNow = Math.floor(now / 3600000) * 3600000;
  const active = tasks.filter((t) => t.status === "running" && Date.parse(t.start_at) <= now);
  const queued = tasks.filter(
    (t) => t.status === "draft" || (t.status === "running" && Date.parse(t.start_at) > now),
  );
  const completed = tasks.filter((t) => t.status === "completed");
  const failed = tasks.filter((t) =>
    t.runs?.some((r) => r.status === "failed" || r.status === "unknown"),
  );
  const since = useMemo(() => new Date(hourNow - days * 86400000).toISOString(), [days, hourNow]);
  const { data: sentRuns = [] } = useQuery({
    queryKey: ["customer-growth", since],
    queryFn: async () => {
      const rows: { sent_at: string | null; quantity: number }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from("runs")
          .select("sent_at, quantity")
          .eq("status", "sent")
          .gte("sent_at", since)
          .order("sent_at")
          .order("id")
          .range(from, from + 999);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 1000) return rows;
      }
    },
  });
  const chart = useMemo(() => {
    const step = days === 1 ? 3600000 : 86400000;
    const n = days === 1 ? 24 : days;
    const end = days === 1 ? Math.ceil(now / step) * step : new Date(now).setHours(24, 0, 0, 0);
    const buckets = Array.from({ length: n }, (_, i) => {
      const start = end - (n - i) * step;
      const d = new Date(start);
      return {
        start,
        label:
          days === 1
            ? `${String(d.getHours()).padStart(2, "0")}:00`
            : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        orders: 0,
        volume: 0,
      };
    });
    const index = (ms: number) => Math.floor((ms - (end - n * step)) / step);
    for (const r of sentRuns) {
      const b = buckets[index(Date.parse(r.sent_at ?? ""))];
      if (b) b.volume += r.quantity;
    }
    for (const t of tasks) {
      const b = buckets[index(Date.parse(t.created_at))];
      if (b) b.orders++;
    }
    return buckets;
  }, [sentRuns, tasks, days, now]);
  const total = chart.reduce((sum, b) => sum + b[series], 0);
  const stats = [
    { label: "Active", value: active.length, icon: Activity, tone: "text-primary", shade: "active", category: "active", detail: "Running now" },
    { label: "Completed", value: completed.length, icon: CheckCircle2, tone: "text-success", shade: "completed", category: "completed", detail: "Finished orders" },
    { label: "Queued", value: queued.length, icon: Clock3, tone: "text-warning", shade: "queued", category: "queued", detail: "Drafts & scheduled" },
    {
      label: "Needs attention",
      value: failed.length,
      icon: AlertTriangle,
      tone: "text-destructive",
      shade: "attention",
      category: "attention",
      detail: "Failed or unconfirmed runs",
    },
    { label: "Cancelled", value: tasks.filter((t) => t.status === "cancelled").length, icon: PackageOpen, tone: "text-muted-foreground", shade: "attention", category: "cancelled", detail: "Cancelled orders" },
  ];
  return (
    <div className="mx-auto max-w-[1500px] px-5 py-8 sm:px-10">
      <header className="studio-heading flex flex-wrap items-center justify-between gap-5 px-6 py-7">
        <div>
          <p className="text-xs font-semibold uppercase text-primary">Your workspace</p>
          <h1 className="mt-2 font-logo text-3xl font-semibold sm:text-4xl">
            Make your next move.
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">Your orders. Your pace. One clear view.</p>
        </div>
        <Button asChild>
          <Link to="/order">
            <Plus className="size-4" /> New order
          </Link>
        </Button>
      </header>
      <section
        className="grid gap-4 border-b py-7 xl:grid-cols-[220px_minmax(0,1fr)]"
        aria-label="Account overview"
      >
        <div className="studio-wallet flex flex-col justify-between p-5">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Wallet className="size-4" /> Available balance
          </div>
          <p className="num mt-3 text-3xl font-semibold">—</p>
          <p className="mt-2 text-xs text-muted-foreground">Wallet not active</p>
          <div className="mt-5 flex items-center justify-between border-t border-primary/20 pt-3 text-xs text-primary"><span>Account overview</span><Wallet className="size-4" /></div>
        </div>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {stats.map((s) => (
            <Link key={s.label} to="/dashboard" search={{ category: s.category }} aria-label={`Show ${s.label.toLowerCase()} orders`} aria-current={category === s.category ? "page" : undefined} className={`studio-metric min-w-0 block rounded-2xl outline-offset-4 ${category === s.category ? "ring-2 ring-primary" : ""}`} data-tone={s.shade}>
              <div className={`mb-3 flex items-center gap-2 ${s.tone}`}>
                <s.icon className="size-4" />
                <dt className="text-xs font-medium text-muted-foreground">{s.label}</dt>
              </div>
              <dd className="num text-3xl font-semibold">{fmtNum(s.value)}</dd>
              <p className="mt-2 min-h-8 text-[11px] leading-4 text-muted-foreground">{s.detail}</p>
              <div className={`studio-meter mt-3 ${s.tone}`} aria-hidden="true"><span style={{ width: `${tasks.length ? Math.min(100, s.value / tasks.length * 100) : 0}%` }} /></div>
              <p className="mt-2 text-[10px] text-muted-foreground">{fmtNum(tasks.length)} total orders</p>
            </Link>
          ))}
        </dl>
      </section>
      <div className="grid gap-9 border-b py-8 xl:grid-cols-[minmax(0,1fr)_280px]">
        <section className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold">Order pulse</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                <span className="num font-semibold text-foreground">{fmtNum(total)}</span>{" "}
                {series === "orders" ? "orders placed" : "quantity submitted"} ·{" "}
                {days === 1 ? "24 hours" : `${days} days`}
              </p>
            </div>
            <div className="flex gap-1" role="group" aria-label="Time range">
              {[1, 7, 30].map((d) => (
                <Button
                  key={d}
                  size="sm"
                  variant={days === d ? "secondary" : "ghost"}
                  aria-pressed={days === d}
                  onClick={() => setDays(d)}
                >
                  {d}D
                </Button>
              ))}
            </div>
          </div>
          <div className="mt-4 flex gap-2" role="group" aria-label="Chart series">
            {(["orders", "volume"] as const).map((s) => (
              <Button
                key={s}
                size="sm"
                variant="ghost"
                className={series === s ? "text-primary" : "text-muted-foreground"}
                aria-pressed={series === s}
                onClick={() => setSeries(s)}
              >
                {s === "orders" ? "Orders" : "Submitted volume"}
              </Button>
            ))}
          </div>
          <div className="studio-chart mt-4 h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart} margin={{ left: -20, right: 8, top: 8 }}>
                <defs>
                  <linearGradient id="customerPulse" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 6" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: "var(--popover)",
                    color: "var(--popover-foreground)",
                    borderColor: "var(--border)",
                    borderRadius: 8,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey={series}
                  name={series === "orders" ? "Orders" : "Submitted quantity"}
                  stroke="var(--primary)"
                  strokeWidth={2.5}
                  fill="url(#customerPulse)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="xl:border-l xl:pl-7">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent activity</h2>
            <ArrowUpRight className="size-4 text-muted-foreground" />
          </div>
          {alerts.length ? (
            <ol className="mt-6 grid gap-5">
              {alerts.slice(0, 4).map((a) => (
                <li key={a.id} className="border-l-2 border-primary/25 pl-3">
                  <p
                    className={`break-words text-xs leading-relaxed ${a.level === "error" ? "text-destructive" : ""}`}
                  >
                    {a.message}
                  </p>
                  <p className="mt-2 text-[11px] text-muted-foreground">{ago(a.created_at)}</p>
                </li>
              ))}
            </ol>
          ) : (
            <div className="mt-6 border-t pt-5">
              <Activity className="size-6 text-primary" />
              <p className="mt-3 text-sm font-medium">A fresh start.</p>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">No activity yet. Your latest order updates will appear here.</p>
              <Button variant="ghost" size="sm" className="mt-4" asChild><Link to="/logs">Activity log <ArrowRight className="size-3" /></Link></Button>
            </div>
          )}
        </section>
      </div>
      <section className="pt-8" aria-label="Filtered orders">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {category === "all" ? "All orders" : `${category.charAt(0).toUpperCase()}${category.slice(1)} orders`} <span className="num ml-2 text-sm text-muted-foreground">{shown.length}</span>
          </h2>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/dashboard" search={{}}>
              All · clear filter <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>
        {!shown.length ? (
          <div className="studio-empty flex flex-wrap items-center justify-between gap-6 px-6 py-8">
            <div className="flex items-center gap-5"><PackageOpen className="size-12 shrink-0 text-primary" /><div>
            <h3 className="font-semibold">No matching orders.</h3>
            <p className="mt-2 text-sm text-muted-foreground">No orders in this category. Select All to see every order.</p>
            <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-primary"><span className="flex items-center gap-1.5"><Layers3 className="size-3.5" /> Social platforms</span><span className="flex items-center gap-1.5"><Activity className="size-3.5" /> Paced orders</span></div>
            </div></div>
            <Button variant="outline" asChild>
              <Link to="/order">
                Explore services <ArrowUpRight className="size-4" />
              </Link>
            </Button>
          </div>
        ) : (
          <ul className="grid gap-3">
            {shown.map((t) => {
              const platform = detectPlatform(t.link, t.name);
              const runs = t.runs ?? [];
              const quantity = runs.reduce((s, r) => s + r.quantity, 0);
              const submitted = runs
                .filter((r) => r.status === "sent")
                .reduce((s, r) => s + r.quantity, 0);
              return (
                <li
                  key={t.id}
                  className="studio-order grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <PlatformIcon platform={platform} />
                    <div className="min-w-0">
                      <Link
                        to="/tasks/$taskId"
                        params={{ taskId: t.id }}
                        className="block truncate text-sm font-semibold"
                      >
                        {t.name}
                      </Link>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {platform.name} · #{t.id.slice(0, 6).toUpperCase()}
                      </p>
                    </div>
                  </div>
                  <div><p className="num text-xs text-muted-foreground">
                    {fmtNum(submitted)} / {fmtNum(quantity)} submitted
                  </p>
                  <div className="studio-meter mt-2 text-primary" role="progressbar" aria-label="Submitted quantity" aria-valuemin={0} aria-valuemax={quantity} aria-valuenow={submitted}><span style={{ width: `${quantity ? Math.min(100, submitted / quantity * 100) : 0}%` }} /></div></div>
                  <StatusBadge status={t.status} />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
