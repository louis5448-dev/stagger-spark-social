import { describe, expect, it } from "vitest";
import { parseBundleItems, providerCost } from "@/lib/pro";

const id = "11111111-1111-4111-8111-111111111111";
describe("pro bundles", () => {
  it("prices a Pro order from the panel's own per-1,000 rate", () => {
    expect(providerCost(2500, 0.4)).toBe(1);
  });
  it("allows at most two backups per engagement type", () => {
    expect(parseBundleItems([{ metric: "views", serviceId: id, backupIds: [id, id, id] }])).toEqual([]);
    expect(parseBundleItems([{ metric: "views", serviceId: id, backupIds: [id, id] }])).toHaveLength(1);
  });
});
