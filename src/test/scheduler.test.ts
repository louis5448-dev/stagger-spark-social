import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const claims: { lookahead_seconds: number; max_rows: number }[] = [];
  const writes: { table: string; value: Record<string, unknown> }[] = [];
  return { remaining: 0, claims, writes, send: vi.fn<() => Promise<string>>() };
});

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: (_name: string, args: { lookahead_seconds: number; max_rows: number }) => {
      state.claims.push(args);
      const n = Math.min(args.max_rows, state.remaining);
      state.remaining -= n;
      return Promise.resolve({ error: null, data: Array.from({ length: n }, (_, i) => ({ id: `run-${state.remaining}-${i}`, task_id: "task", metric_id: "metric", user_id: "owner", seq: i + 1, quantity: 100, planned_at: "2026-12-01T00:00:00Z", attempts: 10 })) });
    },
    from: (table: string) => {
      const query = {
        select: () => query,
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
        maybeSingle: () => Promise.resolve({ data: table === "task_metrics" ? { metric: "views", panel_id: "panel", service_id: "1", retail_service_id: null, backup_service_ids: [] } : table === "tasks" ? { link: "https://instagram.com/reel/test/", name: "Test" } : table === "panels" ? { api_url: "https://provider.test/api/v2", api_key_ciphertext: "encrypted", name: "Panel", api_adapter: null } : { max_retries: 2 } }),
        then: (resolve: (value: { data: never[]; count: number; error: null }) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(resolve),
      };
      return query;
    },
  },
}));
vi.mock("@/lib/crypto.server", () => ({ decryptSecret: () => Promise.resolve("test-key") }));
vi.mock("@/lib/panel-api.server", async (original) => {
  const actual = await original<typeof import("@/lib/panel-api.server")>();
  return { ...actual, addOrder: () => state.send(), getStatuses: () => Promise.resolve({}) };
});

import { runTick } from "@/lib/scheduler.server";
import { PanelError } from "@/lib/panel-api.server";

beforeEach(() => { state.remaining = 0; state.claims = []; state.writes = []; state.send.mockReset(); });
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
  it("holds an ambiguous order for reconciliation without sending it again", async () => {
    state.remaining = 1;
    state.send.mockRejectedValue(new PanelError("Network outcome unknown", "unknown"));
    await runTick();
    expect(state.send).toHaveBeenCalledTimes(1);
    expect(state.writes.some(w => w.table === "runs" && w.value["status"] === "unknown")).toBe(true);
    expect(state.writes.some(w => w.value["status"] === "paused")).toBe(true);
  });
});