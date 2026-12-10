import { useServerFn } from "@tanstack/react-start";
import { getTaskDelivery, getDeliveryLogs } from "@/lib/delivery.functions";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const qk = {
  panels: ["panels"] as const,
  services: (panelId: string | undefined) => ["services", panelId] as const,
  tasks: ["tasks"] as const,
  task: (id: string) => ["task", id] as const,
  logs: (level: string) => ["logs", level] as const,
  notifications: ["notifications"] as const,
  settings: ["settings"] as const,
  dashboard: ["dashboard"] as const,
};

async function must<T>(
  p: PromiseLike<{ data: T | null; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  if (data === null) throw new Error("No data was returned");
  return data;
}

const PANEL_COLS =
  "id, name, api_url, key_last4, api_format, balance, currency, status, last_error, last_synced_at, service_count, created_at";
export const usePanels = () =>
  useQuery({
    queryKey: qk.panels,
    queryFn: () => must(supabase.from("panels").select(PANEL_COLS).eq("pro_owned", false).order("created_at")),
  });

export async function fetchAllServices(panelId: string) {
  const out: Array<{
    id: string;
    service_id: string;
    name: string;
    category: string;
    type: string | null;
    rate: number;
    sell_rate: number | null;
    visible: boolean;
    min_qty: number;
    max_qty: number;
    refill: boolean;
    cancel: boolean;
    platform: string | null;
    customer_name: string | null;
  }> = [];
  for (let from = 0; ; from += 1000) {
    const page = await must(
      supabase
        .from("panel_services")
        .select(
          "id, service_id, name, category, type, rate, sell_rate, visible, min_qty, max_qty, refill, cancel, platform, customer_name",
        )
        .eq("panel_id", panelId)
        .order("category")
        .order("service_id")
        .range(from, from + 999),
    );
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}
export const useServices = (panelId: string | undefined) =>
  useQuery({
    queryKey: qk.services(panelId),
    queryFn: () => fetchAllServices(panelId ?? ""),
    enabled: !!panelId,
  });

export const useTasks = () =>
  useQuery({
    queryKey: qk.tasks,
    queryFn: () =>
      must(
        supabase
          .from("tasks")
          .select("*, task_metrics(id, metric, total), runs(status, quantity)")
          .order("created_at", { ascending: false }),
      ),
    refetchInterval: 30000,
  });

export const useTask = (id: string) => {
  const get = useServerFn(getTaskDelivery);
  return useQuery({
    queryKey: qk.task(id),
    queryFn: () => get({ data: { id } }),
    refetchInterval: 15000,
  });
};
export const useLogs = (level: string) => {
  const get = useServerFn(getDeliveryLogs);
  return useQuery({
    queryKey: qk.logs(level),
    queryFn: () => get({ data: { level } }),
    refetchInterval: 20000,
  });
};
export const useNotifications = () => {
  const get = useServerFn(getDeliveryLogs);
  return useQuery({
    queryKey: qk.notifications,
    queryFn: () => get({ data: { notifications: true } }),
    refetchInterval: 30000,
  });
};

export const DEFAULT_SETTINGS = {
  timezone: "UTC",
  qty_variance: 30,
  gap_variance: 40,
  quiet_start: 1,
  quiet_end: 6,
  max_retries: 2,
  auto_sync_hours: 6,
  default_markup: 40,
};
export const useSettings = () =>
  useQuery({
    queryKey: qk.settings,
    queryFn: async () => {
      const { data: row, error } = await supabase.from("user_settings").select("*").maybeSingle();
      if (error) throw new Error(error.message);
      return (
        row ?? {
          ...DEFAULT_SETTINGS,
          timezone: new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        }
      );
    },
  });

export const useAdminStats = () =>
  useQuery({
    queryKey: ["admin-stats"],
    queryFn: async () => {
      const [total, visible, attention] = await Promise.all([
        supabase.from("panel_services").select("id", { count: "exact", head: true }).eq("pro_owned", false),
        supabase
          .from("panel_services")
          .select("id", { count: "exact", head: true })
          .eq("visible", true),
        supabase
          .from("runs")
          .select("id", { count: "exact", head: true })
          .in("status", ["unknown", "failed"]),
      ]);
      if (total.error) throw new Error(total.error.message);
      if (visible.error) throw new Error(visible.error.message);
      if (attention.error) throw new Error(attention.error.message);
      return {
        totalServices: total.count ?? 0,
        visibleServices: visible.count ?? 0,
        attention: attention.count ?? 0,
      };
    },
    refetchInterval: 30000,
  });

export const useDashboard = () =>
  useQuery({
    queryKey: qk.dashboard,
    queryFn: async () => {
      const now = new Date();
      const dayAgo = new Date(now.getTime() - 86400000).toISOString();
      const dayAhead = new Date(now.getTime() + 86400000).toISOString();
      const [upcoming, sentToday, attention] = await Promise.all([
        must(
          supabase
            .from("runs")
            .select(
              "id, planned_at, quantity, task_id, seq, task_metrics(metric), tasks!inner(name, status)",
            )
            .eq("status", "pending")
            .eq("tasks.status", "running")
            .lte("planned_at", dayAhead)
            .order("planned_at")
            .limit(8),
        ),
        must(
          supabase
            .from("runs")
            .select("planned_at, sent_at")
            .eq("status", "sent")
            .gte("sent_at", dayAgo)
            .limit(1000),
        ),
        must(
          supabase
            .from("runs")
            .select("id", { count: "exact" })
            .in("status", ["unknown", "failed"])
            .limit(1),
        ),
      ]);
      const delays = sentToday
        .filter((r) => r.sent_at)
        .map((r) => (Date.parse(r.sent_at ?? "") - Date.parse(r.planned_at)) / 1000);
      const avgDelay = delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : null;
      return { upcoming, sentCount: sentToday.length, avgDelay, attention: attention.length };
    },
    refetchInterval: 20000,
  });

export const useWallet = () =>
  useQuery({
    queryKey: ["wallet"],
    queryFn: async () => {
      const { data: user } = await supabase.auth.getUser();
      const { data: row, error } = await supabase
        .from("user_wallets")
        .select("balance, is_suspended, is_pro")
        .eq("user_id", user.user?.id ?? "")
        .maybeSingle();
      if (error) throw new Error(error.message);
      return {
        balance: row?.balance ?? 0,
        suspended: row?.is_suspended ?? false,
        pro: row?.is_pro ?? false,
      };
    },
    refetchInterval: 30000,
    refetchOnMount: "always",
  });

export const useWalletTransactions = () =>
  useQuery({
    queryKey: ["wallet-transactions"],
    queryFn: async () => {
      const { data: user } = await supabase.auth.getUser();
      return must(
        supabase
          .from("wallet_transactions")
          .select("id, amount, kind, balance_after, note, task_id, created_at")
          .eq("user_id", user.user?.id ?? "")
          .order("created_at", { ascending: false })
          .limit(100),
      );
    },
    refetchOnMount: "always",
  });
