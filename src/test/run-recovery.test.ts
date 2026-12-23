import { describe, expect, it } from "vitest";
import { refusalRetryAt } from "@/lib/run-recovery";

describe("safe run requeue", () => {
  const now = Date.parse("2026-12-23T10:00:00Z");
  it("requeues a clearly refused run rather than failing after the retry cutoff", () => {
    expect(refusalRetryAt(now, 3, 2)).toBe("2026-12-23T10:01:00.000Z");
  });
  it("backs off repeated refusals to at most fifteen minutes", () => {
    expect(refusalRetryAt(now, 7, 2)).toBe("2026-12-23T10:05:00.000Z");
    expect(refusalRetryAt(now, 100, 2)).toBe("2026-12-23T10:15:00.000Z");
  });
});