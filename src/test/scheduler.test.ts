import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const claims: { lookahead_seconds: number; max_rows: number }[] = [];
  const writes: { table: string; value: Record<string, unknown> }[] = [];
  return { remaining: 0, attempt: 1, backups: false, stuck: false, claims, writes, send: vi.fn<(url: string, key: string, service: string, link: string, quantity: number) => Promise<string>>() };
});

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: (_name: string, args: { lookahead_seconds: number; max_rows: number }) => {
      state.claims.push(args);
      const n = Math.min(args.max_rows, state.remaining);
      state.remaining -= n;
      return Promise.resolve({ error: null, data: Array.from({ length: n }, (_, i) => ({ id: `run-${state.remaining}-${i}`, task_id: "task", metric_id: "metric", user_id: "owner", seq: i + 1, quantity: 100, planned_at: "2026-12-01T00:00:00Z", attempts: state.attempt })) });
    },
    from: (table: string) => {
      const data = table === "panel_services" && state.backups ? [{ id: "backup-1", panel_id: "panel", service_id: "2", min_qty: 1, max_qty: 1000 }, { id: "backup-2", panel_id: "panel", service_id: "3", min_qty: 1, max_qty: 1000 }] : [];
      const query = Object.assign(Promise.resolve({ data, count: 0, error: null }), {
        select: (columns?: string) => table === "runs" && state.stuck && columns === "id, task_id, user_id, seq" ? Promise.resolve({ data: [{ id: "stuck", task_id: "task", user_id: "owner", seq: 7 }] }) : query,
        eq: () => query,
        in: () => query,
        lt: () => query,
        not: () => query,
        or: () => query,
        limit: () => query,
        order: () => query,
        update: (value: Record<string, unknown>) => { state.writes.push({ table, value }); return query; },
        insert: () => query,
        single: () => Promise.resolve({ data: { comments: null } }),
        maybeSingle: () => Promise.resolve({ data: table === "task_metrics" ? { metric: "views", panel_id: "panel", service_id: "1", retail_service_id: null, backup_service_ids: state.backups ? ["backup-1", "backup-2"] : [] } : table === "tasks" ? { link: "https://instagram.com/reel/test/", name: "Test" } : table === "panels" ? { api_url: "https://provider.test/api/v2", api_key_ciphertext: "encrypted", name: "Panel", api_adapter: null } : { max_retries: 2 } }),
      });
      return query;
    },
  },
}));
vi.mock("@/lib/crypto.server", () => ({ decryptSecret: () => Promise.resolve("test-key") }));
vi.mock("@/lib/panel-api.server", async (original) => {
  const actual = await original<typeof import("@/lib/panel-api.server")>();
  return { ...actual, addOrder: (url: string, key: string, service: string, link: string, quantity: number) => state.send(url, key, service, link, quantity), getStatuses: () => Promise.resolve({}) };
});

import { runTick } from "@/lib/scheduler.server";
import { PanelError } from "@/lib/panel-api.server";

beforeEach(() => { state.remaining = 0; state.attempt = 1; state.backups = false; state.stuck = false; state.claims = []; state.writes = []; state.send.mockReset(); });
afterEach(() => vi.restoreAllMocks());

describe("bounded scheduled dispatch", () => {
  it("processes fifty due runs in three-row claims without preclaiming the whole queue", async () => {
    state.remaining = 50;
    state.send.mockResolvedValue("accepted-order");
    expect(await runTick()).toEqual({ claimed: 50 });
    expect(state.send).toHaveBeenCalledTimes(50);
    expect(state.claims.every(c => c.max_rows === 3 && c.lookahead_seconds === 0)).toBe(true);
    expect(state.writes.filter(w => w.table === "runs" && w.value["status"] === "sent")).toHaveLength(50);
  });
  it("requeues clear refusals after the configured retry cutoff without failing or pausing", async () => {
    state.remaining = 1;
    state.send.mockRejectedValue(new PanelError("Insufficient provider balance", "rejected"));
    await runTick();
    expect(state.writes.some(w => w.table === "runs" && w.value["status"] === "pending")).toBe(true);
    expect(state.writes.some(w => w.value["status"] === "failed" || w.value["status"] === "paused")).toBe(false);
  });
  it("automatically reschedules an ambiguous outcome without pausing or reducing quantity", async () => {
    state.remaining = 1;
    state.send.mockRejectedValue(new PanelError("Network outcome unknown", "unknown"));
    await runTick();
    expect(state.send).toHaveBeenCalledTimes(1);
    expect(state.writes.some(w => w.table === "runs" && w.value["status"] === "pending" && typeof w.value["planned_at"] === "string")).toBe(true);
    expect(state.writes.some(w => w.value["status"] === "paused" || w.value["status"] === "unknown" || "quantity" in w.value)).toBe(false);
  });
  it("persists the primary, two retries, backup 1, primary, backup 1, backup 2 sequence across ticks", async () => {
    state.backups = true;
    state.send.mockRejectedValue(new PanelError("Connection cut", "unknown"));
    for (let attempt = 1; attempt <= 7; attempt++) {
      state.attempt = attempt;
      state.remaining = 1;
      await runTick();
    }
    expect(state.send.mock.calls.map(call => call[2])).toEqual(["1", "1", "1", "2", "1", "2", "3"]);
    expect(state.send.mock.calls.every(call => call[4] === 100)).toBe(true);
    expect(state.writes.some(w => w.table === "tasks" && w.value["status"] === "paused")).toBe(false);
  });
  it("records the backup provider and service after an accepted backup run", async () => {
    state.backups = true;
    state.attempt = 7;
    state.remaining = 1;
    state.send.mockResolvedValue("backup-order");
    await runTick();
    expect(state.writes.some(w => w.table === "runs" && w.value["status"] === "sent" && w.value["dispatch_service_id"] === "3" && w.value["panel_order_id"] === "backup-order")).toBe(true);
  });
  it("recovers a stuck sending run without automatically pausing its task", async () => {
    state.stuck = true;
    await runTick();
    expect(state.writes.some(w => w.table === "runs" && w.value["status"] === "pending" && typeof w.value["planned_at"] === "string")).toBe(true);
    expect(state.writes.some(w => w.table === "tasks" || "quantity" in w.value)).toBe(false);
  });
  it.each([new PanelError("Active order with this link", "rejected"), new Error("Unexpected provider error")])("reschedules other errors without an automatic pause: %s", async error => {
    state.remaining = 1;
    state.send.mockRejectedValue(error);
    await runTick();
    expect(state.writes.some(w => w.table === "runs" && w.value["status"] === "pending" && typeof w.value["planned_at"] === "string")).toBe(true);
    expect(state.writes.some(w => w.value["status"] === "paused" || w.value["status"] === "failed")).toBe(false);
  });
});