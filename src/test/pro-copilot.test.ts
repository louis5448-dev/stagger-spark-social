import { describe, expect, it } from "vitest";
import { proCopilotContext } from "@/lib/pro-copilot";

describe("Pro Copilot private workspace context", () => {
  it("keeps connected service rates and bundle backups without leaking credentials", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const context = proCopilotContext(
      [{ id: "own", name: "My panel", currency: "USD", balance: 4, status: "ok", api_key_ciphertext: "private-key" }],
      [{ id, panel_id: "own", name: "Instagram Views", rate: 0.4, min_qty: 100, max_qty: 10000, type: "Default", token: "private-token" },
        { id: "foreign", panel_id: "other", name: "Other user service", rate: 1, min_qty: 1, max_qty: 10000, type: "Default" }],
      [{ name: "Reel boost", platform: "instagram", items: [{ metric: "views", serviceId: id, backupIds: [id] }] }],
    );
    expect(JSON.parse(context)).toMatchObject({ services: [{ id, rate: 0.4, min_qty: 100, max_qty: 10000 }], bundles: [{ name: "Reel boost", items: [{ backupIds: [id] }] }] });
    expect(context).not.toContain("private-key");
    expect(context).not.toContain("private-token");
    expect(context).not.toContain("Other user service");
  });
});