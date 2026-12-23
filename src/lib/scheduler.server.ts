// One scheduler tick: send due runs, recover stuck sends, close finished tasks, poll order status, auto-sync services.
import { supabaseAdmin as admin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { providerRemains } from "./delivery";
import { refusalRetryAt } from "./run-recovery";
import { decryptSecret } from "./crypto.server";
import {
  poolCompatible,
  activeLinkCollision,
  collisionDelay,
  dispatchPool,
  type PoolService,
} from "./service-pool";
import { addOrder, getStatuses, PanelError, panelAdapterSchema, type PanelAdapter } from "./panel-api.server";

type Run = {
  id: string;
  task_id: string;
  metric_id: string;
  user_id: string;
  seq: number;
  planned_at: string;
  quantity: number;
  attempts: number;
  comments?: string | null;
};
type KeyCache = Map<string, { url: string; key: string; name: string; adapter: PanelAdapter | undefined }>;

async function panelCreds(panelId: string, keyCache: KeyCache) {
  const hit = keyCache.get(panelId);
  if (hit) return hit;
  const { data } = await admin
    .from("panels")
    .select("api_url, api_key_ciphertext, name, api_adapter")
    .eq("id", panelId)
    .maybeSingle();
  if (!data) throw new PanelError("Panel was deleted", "rejected");
  const parsed = panelAdapterSchema.safeParse(data.api_adapter);
  const v = {
    url: data.api_url,
    key: await decryptSecret(data.api_key_ciphertext),
    name: data.name,
    adapter: parsed.success ? parsed.data : undefined,
  };
  keyCache.set(panelId, v);
  return v;
}

async function log(
  userId: string,
  taskId: string | null,
  runId: string | null,
  level: string,
  kind: string,
  message: string,
  notify = false,
  detail?: Json,
) {
  await admin.from("activity_log").insert({
    user_id: userId,
    task_id: taskId,
    run_id: runId,
    level,
    kind,
    message,
    notify,
    ...(detail ? { detail } : {}),
  });
}

async function pauseTask(taskId: string, userId: string, reason: string) {
  await admin
    .from("tasks")
    .update({ status: "paused", pause_reason: "Delivery needs attention. Contact support." })
    .eq("id", taskId)
    .eq("status", "running");
  await log(userId, taskId, null, "error", "task", `Task paused: ${reason}`, true);
}

async function sendRun(run: Run, maxRetries: number, keyCache: KeyCache) {
  const [{ data: metric }, { data: task }] = await Promise.all([
    admin
      .from("task_metrics")
      .select("metric, panel_id, service_id, retail_service_id, backup_service_ids")
      .eq("id", run.metric_id)
      .maybeSingle(),
    admin.from("tasks").select("link, name").eq("id", run.task_id).maybeSingle(),
  ]);
  if (!metric || !task) return;
  try {
    const { data: fullRun } = await admin.from("runs").select("comments").eq("id", run.id).single();
    let pool: PoolService[] = [
      {
        id: "primary",
        panel_id: metric.panel_id,
        service_id: metric.service_id,
        min_qty: 1,
        max_qty: 2147483647,
      },
    ];
    if (metric.retail_service_id) {
      const { data: members } = await admin
        .from("service_pool_members")
        .select("wholesale_service_id")
        .eq("retail_service_id", metric.retail_service_id)
        .order("position");
      if (members?.length) {
        const { data: services } = await admin
          .from("panel_services")
          .select("id,panel_id,service_id,name,type,platform,min_qty,max_qty")
          .in(
            "id",
            members.map((m) => m.wholesale_service_id),
          );
        const { data: primary } = await admin.from("panel_services")
          .select("id,panel_id,service_id,name,type,platform,min_qty,max_qty")
          .eq("panel_id", metric.panel_id).eq("service_id", metric.service_id).maybeSingle();
        pool = members.flatMap((m) => {
          const service = services?.find((s) => s.id === m.wholesale_service_id);
          return service && primary && poolCompatible(primary, service, run.quantity)
            ? [service]
            : [];
        });
      }
    }
    if (!metric.retail_service_id && metric.backup_service_ids.length) {
      const { data: backups } = await admin
        .from("panel_services")
        .select("id,panel_id,service_id,min_qty,max_qty")
        .in("id", metric.backup_service_ids);
      for (const id of metric.backup_service_ids) {
        const b = backups?.find((s) => s.id === id);
        if (b && run.quantity >= b.min_qty && run.quantity <= b.max_qty) pool.push(b);
      }
    }
    if (!pool.length) throw new PanelError("No compatible service covers this batch", "rejected");
    const result = await dispatchPool(
      pool,
      async (member) => {
        const creds = await panelCreds(member.panel_id, keyCache);
        return addOrder(
          creds.url,
          creds.key,
          member.service_id,
          task.link,
          run.quantity,
          fullRun?.comments ?? undefined,
          creds.adapter,
        );
      },
      (e) => e instanceof PanelError && e.kind === "rejected" && activeLinkCollision(e.message),
      2,
      () => new Promise((resolve) => setTimeout(resolve, 750 + Math.random() * 500)),
    );
    const orderId = result.orderId;
    const sentAt = new Date();
    await admin
      .from("runs")
      .update({
        status: "sent",
        sent_at: sentAt.toISOString(),
        panel_order_id: orderId,
        dispatch_panel_id: result.member.panel_id,
        dispatch_service_id: result.member.service_id,
        error: null,
      })
      .eq("id", run.id);
    const delay = Math.round((sentAt.getTime() - Date.parse(run.planned_at)) / 1000);
    await log(
      run.user_id,
      run.task_id,
      run.id,
      "info",
      "run",
      `${metric.metric} run #${run.seq}: ${run.quantity} sent via ${result.member.panel_id === metric.panel_id && result.member.service_id === metric.service_id ? "primary" : "backup"} service ${result.member.service_id} — order ${orderId} (${delay >= 0 ? "+" : ""}${delay}s)`,
      false,
      { planned_at: run.planned_at, sent_at: sentAt.toISOString(), delay_s: delay },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error";
    const rejected = e instanceof PanelError && e.kind === "rejected";
    if (rejected && activeLinkCollision(msg)) {
      // Panel allows one active order per link+service: wait for the previous one to finish, without using up a retry.
      await admin
        .from("runs")
        .update({
          status: "pending",
          attempts: Math.max(0, run.attempts - 1),
          planned_at: collisionDelay(Date.now(), Math.random()),
          error: msg,
        })
        .eq("id", run.id);
      await admin
        .from("runs")
        .update({ status_checked_at: null })
        .eq("metric_id", run.metric_id)
        .eq("status", "sent");
      await log(
        run.user_id,
        run.task_id,
        run.id,
        "info",
        "run",
        `${metric.metric} run #${run.seq} waiting — previous order on this link is still active; will try again in about a minute`,
      );
    } else if (rejected) {
      // Panel explicitly refused: no order exists, so retrying cannot double-send.
      await admin
        .from("runs")
        .update({
          status: "pending",
          planned_at: refusalRetryAt(Date.now(), run.attempts, maxRetries),
          error: msg,
        })
        .eq("id", run.id);
      await log(
        run.user_id,
        run.task_id,
        run.id,
        "warning",
        "run",
        `${metric.metric} run #${run.seq} refused by panel (${msg}); queued for a later retry`,
      );
    } else {
      // No clear answer: the order may exist. Never resend automatically.
      await admin.from("runs").update({ status: "unknown", error: msg }).eq("id", run.id);
      await pauseTask(
        run.task_id,
        run.user_id,
        `${metric.metric} run #${run.seq} got no clear reply (${msg}). Check your panel's orders, then mark it sent or retry.`,
      );
    }
  }
}

export async function runTick() {
  const keyCache: KeyCache = new Map();
  const started = Date.now();
  // Reconcile earlier accepted orders even on ticks with a large dispatch queue.
  await pollStatuses(keyCache);
  const retryCache = new Map<string, number>();
  let claimed = 0;
  // Claim only the next bounded batch, never 60 rows that may outlive this tick.
  while (claimed < 60 && Date.now() - started < 20000) {
    const { data: due, error } = await admin.rpc("claim_due_runs", {
      lookahead_seconds: 0,
      max_rows: 3,
    });
    if (error) throw new Error(error.message);
    const runs: Run[] = due ?? [];
    if (!runs.length) break;
    claimed += runs.length;
    for (const r of runs) {
      if (!retryCache.has(r.user_id)) {
        const { data } = await admin
          .from("user_settings")
          .select("max_retries")
          .eq("user_id", r.user_id)
          .maybeSingle();
        retryCache.set(r.user_id, data?.max_retries ?? 2);
      }
    }
    await Promise.all(runs.map((r) => sendRun(r, retryCache.get(r.user_id) ?? 2, keyCache)));
  }

  // A send that never finished (worker died mid-request) is treated as unknown, never resent.
  const { data: stuck } = await admin
    .from("runs")
    .update({ status: "unknown", error: "Send did not complete" })
    .eq("status", "sending")
    .lt("claimed_at", new Date(Date.now() - 5 * 60000).toISOString())
    .select("task_id, user_id, seq");
  for (const s of stuck ?? [])
    await pauseTask(
      s.task_id,
      s.user_id,
      `Run #${s.seq} send did not complete. Check your panel before resuming.`,
    );

  // Close tasks with nothing left to send.
  const { data: active } = await admin
    .from("tasks")
    .select("id, user_id, name")
    .eq("status", "running");
  for (const t of active ?? []) {
    const { count, error: countError } = await admin
      .from("runs")
      .select("id", { count: "exact", head: true })
      .eq("task_id", t.id)
      .in("status", ["pending", "sending", "unknown", "failed"]);
    if (!countError && count === 0) {
      await admin.rpc("refund_task_unsent", { _task_id: t.id });
      await admin
        .from("tasks")
        .update({ status: "completed", completed_at: new Date().toISOString() })
        .eq("id", t.id);
      await log(
        t.user_id,
        t.id,
        null,
        "success",
        "task",
        `“${t.name}” finished — all runs sent`,
        true,
      );
    }
  }

  if (Date.now() - started < 25000) await autoSync(keyCache);
  return { claimed };
}

async function pollStatuses(keyCache: KeyCache) {
  const { data: rows } = await admin
    .from("runs")
    .select("id, metric_id, dispatch_panel_id, panel_order_id, task_metrics!inner(panel_id)")
    .eq("status", "sent")
    .not("panel_order_id", "is", null)
    .or(
      `status_checked_at.is.null,status_checked_at.lt.${new Date(Date.now() - 10 * 60000).toISOString()}`,
    )
    .or("order_status.is.null,order_status.not.in.(Completed,Canceled,Partial,Refunded)")
    .limit(100);
  const byPanel = new Map<string, { id: string; order: string }[]>();
  for (const r of rows ?? []) {
    const pid = r.dispatch_panel_id ?? r.task_metrics.panel_id;
    const arr = byPanel.get(pid) ?? [];
    arr.push({ id: r.id, order: r.panel_order_id ?? "" });
    byPanel.set(pid, arr);
  }
  const now = new Date().toISOString();
  for (const [pid, list] of byPanel) {
    try {
      const creds = await panelCreds(pid, keyCache);
      const res = await getStatuses(
        creds.url,
        creds.key,
        list.map((l) => l.order),
        creds.adapter,
      );
      for (const l of list) {
        const s = res[l.order];
        const validRemains = providerRemains(s?.remains);
        await admin
          .from("runs")
          .update({
            status_checked_at: now,
            ...(s?.status ? { order_status: s.status } : {}),
            ...(validRemains !== null ? { order_remains: validRemains } : {}),
          })
          .eq("id", l.id);
        // Customer orders get money back for whatever the provider did not deliver (once per run).
        if (s?.status && /^(cancell?ed|partial|refunded)$/i.test(s.status)) {
          const remains = validRemains ?? (/^partial$/i.test(s.status) ? null : 2147483647);
          if (remains === null) continue;
          const { error: refundError } = await admin.rpc("refund_run_remains", {
            _run_id: l.id,
            _remains: remains,
          });
          if (refundError) console.error("refund failed", l.id, refundError.message);
        }
      }
    } catch (e) {
      console.error("status poll failed", pid, e);
      for (const l of list)
        await admin.from("runs").update({ status_checked_at: now }).eq("id", l.id);
    }
  }
}

async function autoSync(keyCache: KeyCache) {
  const { data: panels } = await admin
    .from("panels")
    .select("id, user_id, api_url, name, last_synced_at, pro_owned")
    .order("last_synced_at", { ascending: true, nullsFirst: true })
    .limit(5);
  for (const p of panels ?? []) {
    const { data: s } = await admin
      .from("user_settings")
      .select("auto_sync_hours")
      .eq("user_id", p.user_id)
      .maybeSingle();
    const hours = s?.auto_sync_hours ?? 6;
    if (p.last_synced_at && Date.parse(p.last_synced_at) > Date.now() - hours * 3600000) continue;
    try {
      const creds = await panelCreds(p.id, keyCache);
      const { syncPanelServices } = await import("./panel-sync.server");
      const n = await syncPanelServices(admin, p, creds.key);
      await log(p.user_id, null, null, "info", "sync", `Auto-synced ${n} services from ${p.name}`);
    } catch (e) {
      await admin
        .from("panels")
        .update({
          status: "error",
          last_error: e instanceof Error ? e.message : "sync failed",
          last_synced_at: new Date().toISOString(),
        })
        .eq("id", p.id);
    }
    return; // one panel per tick
  }
}
