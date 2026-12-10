import { describe, expect, it } from "vitest";
import { rateRows, toInr } from "@/lib/currency";
import { rankServices, recommendedPool, serviceEvidence, type FinderService } from "@/lib/service-finder";

const rates = [{ currency: "USD", inr_rate: 88 }];
describe("rupee conversion", () => {
  it("converts a dollar provider price to rupees", () => expect(toInr(0.5, "usd", rates)).toBe(44));
  it("leaves rupee prices unchanged", () => expect(toInr(12, "INR", rates)).toBe(12));
  it("never guesses a rate for an unknown currency", () => expect(toInr(1, "XYZ", rates)).toBeNull());
  it("turns reference rates quoted per rupee into rupees per unit", () => {
    expect(rateRows([{ date: "2026-12-10", base: "INR", quote: "USD", rate: 0.0125 }])).toEqual([
      { currency: "USD", inr_rate: 80, source_date: "2026-12-10" },
    ]);
  });
});

const svc = (id: string, name: string, rate: number, over: Partial<FinderService> = {}): FinderService => ({
  id, panel_id: "p1", name, category: "Instagram", platform: "instagram", type: "Default",
  min_qty: 10, max_qty: 100000, rate, refill: false, costInr: rate * 88, ...over,
});
describe("best service finder", () => {
  it("estimates the time for a run from the advertised speed", () => {
    expect(serviceEvidence("Instagram Views [Speed: 12K/hour]", 200).minutes).toBe(1);
  });
  it("gives no estimate when the provider states no speed", () => {
    expect(serviceEvidence("Instagram Views", 200).minutes).toBeNull();
  });
  it("skips services whose limits do not cover the run size", () => {
    const ranked = rankServices([svc("a", "Instagram Views", 1, { min_qty: 500 }), svc("b", "Instagram Views", 2)], { quantity: 200, metric: "views", priority: "price" });
    expect(ranked.map((s) => s.id)).toEqual(["b"]);
  });
  it("puts instant services first for fast orders and cheapest first for price", () => {
    const list = [svc("cheap", "Instagram Views", 1), svc("fast", "Instagram Views Instant", 3)];
    expect(rankServices(list, { quantity: 200, metric: "views", priority: "fast" })[0]?.id).toBe("fast");
    expect(rankServices(list, { quantity: 200, metric: "views", priority: "price" })[0]?.id).toBe("cheap");
  });
  it("prefers backups from a different provider and never mixes service types", () => {
    const ranked = rankServices(
      [svc("a", "Instagram Views", 1), svc("same", "Instagram Views HQ", 2), svc("other", "Instagram Views Real", 3, { panel_id: "p2" }), svc("likes", "Instagram Likes", 1)],
      { quantity: 200, metric: "views", priority: "price" },
    );
    expect(recommendedPool(ranked).map((s) => s.id)).toEqual(["a", "other", "same"]);
  });
});
