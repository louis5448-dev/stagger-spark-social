import { beforeEach, describe, expect, it, vi } from "vitest";
import { invokeHandler } from "./invoke";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: ((input: unknown) => unknown) | undefined;
    const builder = {
      middleware: () => builder,
      inputValidator: (v: (input: unknown) => unknown) => { validate = v; return builder; },
      handler: (h: (input: unknown) => unknown) => (input: { data: unknown; context: unknown }) => h({ ...input, data: validate ? validate(input.data) : input.data }),
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }));
import { placeProOrder, syncProPanel } from "@/lib/pro.functions";

const userId = "10000000-0000-4000-8000-000000000001";
const serviceId = "10000000-0000-4000-8000-000000000002";
const bundleId = "10000000-0000-4000-8000-000000000003";
const taskId = "10000000-0000-4000-8000-000000000004";
const link = "https://www.instagram.com/reel/ABC/";
const context = { userId };
const order = { bundleId, name: "Pro test", link, durationMin: 360, curve: "natural_decay", lines: [{ metric: "views", runs: [{ offsetMin: 0, quantity: 100 }] }] };

function query(data: unknown) {
  const builder = Object.assign(Promise.resolve({ data, error: null }), {
    select: vi.fn(), eq: vi.fn(), in: vi.fn(), insert: vi.fn(), update: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
    single: vi.fn().mockResolvedValue({ data, error: null }),
  });
  for (const fn of [builder.select, builder.eq, builder.in, builder.insert, builder.update]) fn.mockReturnValue(builder);
  return builder;
}

beforeEach(() => vi.clearAllMocks());
describe("Pro access and order placement", () => {
  it("blocks non-Pro members from their own provider actions", async () => {
    mocks.from.mockReturnValue(query({ is_pro: false, is_suspended: false }));
    await expect(invokeHandler(syncProPanel, { data: { panelId: serviceId }, context })).rejects.toThrow("Pro membership required");
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });
  it("blocks suspended Pro members", async () => {
    mocks.from.mockReturnValue(query({ is_pro: true, is_suspended: true }));
    await expect(invokeHandler(placeProOrder, { data: order, context })).rejects.toThrow("suspended");
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });
  it("requires the provider to belong to the current Pro member", async () => {
    const panel = query(null);
    mocks.from.mockReturnValueOnce(query({ is_pro: true, is_suspended: false })).mockReturnValueOnce(panel);
    await expect(invokeHandler(syncProPanel, { data: { panelId: serviceId }, context })).rejects.toThrow("Panel not found");
    expect(panel.eq).toHaveBeenCalledWith("user_id", userId);
    expect(panel.eq).toHaveBeenCalledWith("pro_owned", true);
  });
  it.each([true, false])("places a Pro order without wallet debit, with fresh preview = %s", async (fresh) => {
    const tasks = query({ id: taskId });
    const services = query([{ id: serviceId, panel_id: serviceId, service_id: "42", name: "Instagram Views", type: "Default", rate: 0.4, min_qty: 100, max_qty: 10000 }]);
    const preview = query(fresh ? { snapshot: { link, caption: "Reel", creator: "creator", thumbnail: null, views: 1200, likes: 25, observedAt: new Date().toISOString() } } : null);
    mocks.from.mockImplementation((table: string) => {
      if (table === "user_wallets") return query({ is_pro: true, is_suspended: false });
      if (table === "pro_bundles") return query({ items: [{ metric: "views", serviceId, backupIds: [] }] });
      if (table === "panel_services") return services;
      if (table === "reel_preflights") return preview;
      if (table === "tasks") return tasks;
      if (table === "task_metrics") return query([{ id: serviceId, metric: "views" }]);
      return query(null);
    });
    await expect(invokeHandler(placeProOrder, { data: order, context })).resolves.toEqual({ id: taskId });
    expect(tasks.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: userId, price: null, source: "pro", initial_views: fresh ? 1200 : null, initial_likes: fresh ? 25 : null, telemetry_source: fresh ? "apify" : "provider" }));
    expect(services.eq).toHaveBeenCalledWith("user_id", userId);
    expect(preview.eq).toHaveBeenCalledWith("user_id", userId);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(tasks.update).toHaveBeenCalledWith(expect.objectContaining({ status: "running" }));
  });
});