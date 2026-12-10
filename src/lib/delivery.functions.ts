import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { publicLog } from "./customer-privacy";
export const getTaskDelivery = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed, error } = await context.supabase
      .from("tasks")
      .select("id")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error("Unable to load order");
    if (!allowed) return null;
    const role = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    const isAdmin = !role.error && role.data === true;
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    const [{ data: task }, metrics, runs] = await Promise.all([
      admin.from("tasks").select("*").eq("id", data.id).single(),
      admin.from("task_metrics").select("*").eq("task_id", data.id),
      admin.from("runs").select("*").eq("task_id", data.id).order("planned_at").limit(5000),
    ]);
    if (!task || metrics.error || runs.error) throw new Error("Unable to load delivery");
    return {
      task: {
        ...task,
        pause_reason:
          !isAdmin && task.pause_reason
            ? "Delivery needs attention. Contact support."
            : task.pause_reason,
      },
      metrics: metrics.data.map((m) => ({
        ...m,
        panel_id: isAdmin ? m.panel_id : "",
        service_id: isAdmin ? m.service_id : "",
        service_name: isAdmin ? m.service_name : m.metric,
        retail_service_id: null,
      })),
      runs: runs.data.map((r) => ({
        ...r,
        dispatch_panel_id: isAdmin ? r.dispatch_panel_id : null,
        dispatch_service_id: isAdmin ? r.dispatch_service_id : null,
        comments: null,
        panel_order_id: isAdmin ? r.panel_order_id : null,
        error: isAdmin ? r.error : r.status === "pending" ? null : r.error ? "Delivery update pending" : null,
      })),
    };
  });
export const getDeliveryLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        taskId: z.string().uuid().optional(),
        level: z.string().max(20).optional(),
        notifications: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const role = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    const isAdmin = !role.error && role.data === true;
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    let q = admin
      .from("activity_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300);
    if (!isAdmin) q = q.eq("user_id", context.userId);
    if (data.taskId) q = q.eq("task_id", data.taskId);
    if (data.level && data.level !== "all") q = q.eq("level", data.level);
    if (data.notifications) q = q.eq("notify", true);
    const { data: rows, error } = await q;
    if (error) throw new Error("Unable to load delivery activity");
    return rows.map((r) => ({
      ...r,
      message: isAdmin ? r.message : publicLog(r.message, r.kind, r.level),
      detail: isAdmin ? r.detail : null,
    }));
  });
export const markDeliveryLogsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ids: z.array(z.string().uuid()).max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    const { error } = await admin
      .from("activity_log")
      .update({ read: true })
      .eq("user_id", context.userId)
      .in("id", data.ids);
    if (error) throw new Error("Unable to update alerts");
    return { ok: true };
  });
