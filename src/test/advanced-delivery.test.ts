import { describe, expect, it, vi } from "vitest";
import { activeLinkCollision, collisionDelay, dispatchPool, rotatePool, poolCompatible, recoveryMember } from "@/lib/service-pool";
import { countdown, reportedDelivered, providerRemains, type DeliveryRun } from "@/lib/delivery";
import { parseReelSnapshot, reelLink, verifiedBaseline } from "@/lib/reel-telemetry";
import { publicLog } from "@/lib/customer-privacy";
const link = "https://www.instagram.com/reel/ABC123/";
const run: DeliveryRun = {
  quantity: 250,
  status: "sent",
  order_status: null,
  order_remains: null,
  planned_at: "2026-12-09T12:00:00Z",
  sent_at: "2026-12-09T12:00:01Z",
  status_checked_at: "2026-12-09T12:10:00Z",
};
describe("multi-service pacing", () => {
  it("restarts the recovery cycle after both backups without dropping the run", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(attempt => recoveryMember(["primary", "backup1", "backup2"], attempt))).toEqual(["primary", "primary", "primary", "backup1", "primary", "backup1", "backup2", "primary"]);
    expect(recoveryMember([], 1)).toBeUndefined();
    expect(recoveryMember(["primary"], 100)).toBe("primary");
    expect(recoveryMember(["primary", "backup1"], 4)).toBe("backup1");
  });
  it("alternates three services by batch and cycles back", () => {
    expect([1, 2, 3, 4].map((seq) => rotatePool(["A", "B", "C"], seq)[0])).toEqual([
      "A",
      "B",
      "C",
      "A",
    ]);
  });
  it("tries the primary three times, then the first backup", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error("Active order with this link"))
      .mockRejectedValueOnce(new Error("Active order with this link"))
      .mockRejectedValueOnce(new Error("Active order with this link"))
      .mockResolvedValueOnce("order-2");
    await expect(
      dispatchPool(["A", "B"], send, (e) => e instanceof Error && activeLinkCollision(e.message)),
    ).resolves.toEqual({ member: "B", orderId: "order-2" });
    expect(send.mock.calls.map((c) => c[0])).toEqual(["A", "A", "A", "B"]);
  });
  it("stays on the primary when a retry gets through", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error("You have an active order with this link"))
      .mockResolvedValueOnce("order-1");
    await expect(dispatchPool(["A", "B"], send, () => true)).resolves.toEqual({ member: "A", orderId: "order-1" });
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("never fails over on an ambiguous outcome that could double-send", async () => {
    const send = vi.fn().mockRejectedValue(new Error("Network timeout"));
    await expect(
      dispatchPool(["A", "B"], send, (e) => e instanceof Error && activeLinkCollision(e.message)),
    ).rejects.toThrow("Network timeout");
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("reports a collision, not a failure, after primary and both backups stay busy", async () => {
    const send = vi.fn().mockRejectedValue(new Error("active order"));
    await expect(dispatchPool(["A", "B", "C"], send, () => true)).rejects.toThrow("active order");
    expect(send.mock.calls.map((c) => c[0])).toEqual(["A", "A", "A", "B", "B", "B", "C", "C", "C"]);
  });
  it("queues for one minute plus bounded jitter", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    expect(Date.parse(collisionDelay(now, 0)) - now).toBe(60000);
    expect(Date.parse(collisionDelay(now, 1)) - now).toBe(90000);
  });
});
describe("honest delivery and countdown", () => {
  it("does not count provider acceptance as delivered", () =>
    expect(reportedDelivered(run)).toBe(0));
  it("counts a completed run as fulfilled", () =>
    expect(reportedDelivered({ ...run, order_status: "Completed" })).toBe(250));
  it("counts partial fulfillment only from reported remains", () => {
    expect(reportedDelivered({ ...run, order_status: "Partial", order_remains: 75 })).toBe(175);
    expect(reportedDelivered({ ...run, order_status: "Partial" })).toBe(0);
  });
  it("never counts an unsent run as fulfilled", () =>
    expect(reportedDelivered({ ...run, status: "pending", order_status: "Completed" })).toBe(0));
  it("shows remaining time without pretending a due batch is submitted", () => {
    expect(countdown(Date.parse("2026-12-09T11:56:18Z"), run.planned_at)).toBe("03m 42s");
    expect(countdown(Date.parse("2026-12-09T12:01:00Z"), run.planned_at)).toBe(
      "due — awaiting dispatch",
    );
  });
});
describe("optional reel context and privacy", () => {
  it("accepts public Instagram reels and rejects arbitrary hosts", () => {
    expect(reelLink(link + "?igsh=abc")).toBe(link);
    expect(reelLink("https://instagram.com.evil.test/reel/ABC123")).toBeNull();
    expect(reelLink("https://localhost/reel/ABC123")).toBeNull();
  });
  it("does not turn missing counts into invented zeros", () => {
    const snapshot = parseReelSnapshot(
      { url: link, caption: "A reel" },
      link,
      "2026-12-09T12:00:00Z",
    );
    expect(snapshot?.views).toBeNull();
    expect(snapshot?.likes).toBeNull();
  });
  it("rejects an actor result for another reel", () =>
    expect(
      parseReelSnapshot(
        { url: "https://www.instagram.com/reel/OTHER/", videoPlayCount: 300 },
        link,
        "2026-12-09T12:00:00Z",
      ),
    ).toBeNull());
  it("locks only a recent server-verified snapshot of the same reel", () => {
    const snapshot = parseReelSnapshot(
      { url: link, videoPlayCount: 321, likesCount: 17 },
      link,
      "2026-12-09T12:00:00Z",
    );
    expect(verifiedBaseline(snapshot, link, Date.parse("2026-12-09T12:05:00Z"))?.views).toBe(321);
    expect(verifiedBaseline(snapshot, link, Date.parse("2026-12-09T12:11:00Z"))).toBeNull();
    expect(verifiedBaseline(null, link, Date.parse("2026-12-09T12:05:00Z"))).toBeNull();
  });
  it("removes provider identities and IDs from customer log text", () => {
    const raw = "SMM Raja order 999 service 123 active order";
    expect(publicLog(raw, "run", "info")).toBe("Batch delivery status updated.");
    expect(publicLog("views run #2: 200 sent via backup service 55", "run", "info")).toBe("Batch delivery status updated.");
    expect(publicLog("Secret Panel failed service 987", "run", "error")).toBe(
      "Delivery needs attention. Support can check this order.",
    );
  });
});

describe("provider remains validation", () => {
  it("does not turn missing or invalid provider counts into full fulfillment", () => {
    expect(providerRemains("unknown")).toBeNull();
    expect(providerRemains("")).toBeNull();
    expect(providerRemains(null)).toBeNull();
    expect(providerRemains("75")).toBe(75);
  });
});

describe("compatible pool members", () => {
  it("allows covering views backups, never likes or smaller batch limits", () => {
    const primary = {
      name: "Instagram Views",
      platform: "instagram",
      type: "Default",
      min_qty: 100,
      max_qty: 1000,
    };
    expect(
      poolCompatible(primary, { ...primary, name: "Reel Views", min_qty: 50, max_qty: 2000 }, 250),
    ).toBe(true);
    expect(poolCompatible(primary, { ...primary, name: "Instagram Likes" }, 250)).toBe(false);
    expect(poolCompatible(primary, { ...primary, max_qty: 200 }, 250)).toBe(false);
  });
});
