import { afterEach, describe, expect, it, vi } from "vitest";
import { addOrder, discoverPanel, getBalance, getServices, normalizeApiUrl, parseServices } from "@/lib/panel-api.server";

const reply = (body: string, status = 200) => new Response(body, { status });
afterEach(() => vi.unstubAllGlobals());

describe("universal panel API", () => {
  it("accepts v1, v2, v3 URLs and adds /api/v2 to a bare domain", () => {
    expect(normalizeApiUrl("https://p.com/api/v3/")).toBe("https://p.com/api/v3");
    expect(normalizeApiUrl("https://p.com/api/v1")).toBe("https://p.com/api/v1");
    expect(normalizeApiUrl("https://p.com")).toBe("https://p.com/api/v2");
  });
  it("falls back to JSON when form requests are not understood", async () => {
    const f = vi.fn().mockResolvedValueOnce(reply('{"error":"Incorrect request"}', 404)).mockResolvedValueOnce(reply('{"balance":"12.5","currency":"INR"}'));
    vi.stubGlobal("fetch", f);
    expect(await getBalance("https://p.com/api/v3", "k")).toEqual({ balance: 12.5, currency: "INR" });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("stops on an invalid key without trying other formats", async () => {
    const f = vi.fn().mockResolvedValue(reply('{"error":"Invalid API key"}', 401));
    vi.stubGlobal("fetch", f);
    await expect(getBalance("https://p.com/api/v3", "k")).rejects.toThrow("Invalid API key");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("never resends an order after a server error", async () => {
    const f = vi.fn().mockResolvedValue(reply("oops", 502));
    vi.stubGlobal("fetch", f);
    await expect(addOrder("https://p.com/api/v2", "k", "1", "https://x.com/a", 100)).rejects.toThrow();
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("follows same-host redirects for read-only API requests", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response(null, { status: 307, headers: { Location: "/api/v3/" } })).mockResolvedValueOnce(reply('{"balance":"9","currency":"INR"}'));
    vi.stubGlobal("fetch", f);
    expect(await getBalance("https://p.com/api/v2", "k")).toEqual({ balance: 9, currency: "INR" });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("does not forward credentials to another host", async () => {
    const f = vi.fn().mockResolvedValue(new Response(null, { status: 302, headers: { Location: "https://other.com/api/v2" } }));
    vi.stubGlobal("fetch", f);
    await expect(getBalance("https://p.com/api/v2", "k")).rejects.toThrow("another host");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("never replays redirected orders", async () => {
    const f = vi.fn().mockResolvedValue(new Response(null, { status: 307, headers: { Location: "/api/v3" } }));
    vi.stubGlobal("fetch", f);
    await expect(addOrder("https://p.com/api/v2", "k", "1", "https://x.com/a", 100)).rejects.toThrow("verify its orders");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("discovers a form provider using api_key authentication", async () => {
    const f = vi.fn((_url: string, init: RequestInit) => Promise.resolve(init.body instanceof URLSearchParams && init.body.has("api_key") ? reply('{"balance":"8","currency":"INR"}') : reply('{"error":"API key is required"}', 401)));
    vi.stubGlobal("fetch", f);
    expect((await discoverPanel("https://p.com/api/v1", "test-key")).adapter).toEqual({ mode: "form", auth: "api_key", rest: false });
  });
  it("reads wrapped and keyed service lists", async () => {
    expect(parseServices({ data: [{ id: 5, name: "Views", price: "0.5", min: "10", max: "100" }] })[0]).toMatchObject({ service: "5", rate: 0.5, min: 10, max: 100 });
    expect(parseServices({ "7": { name: "Likes", rate: 1 } })[0]?.service).toBe("7");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply('[{"service":1,"name":"A","rate":"1","min":"1","max":"9"}]')));
    expect(await getServices("https://p.com/api/v2", "k")).toHaveLength(1);
  });
  it("finds a provider that wants the key as a bearer token and remembers that format", async () => {
    const f = vi.fn((_url: string, init: RequestInit) => {
      const auth = new Headers(init.headers).get("Authorization");
      return Promise.resolve(auth === "Bearer secret-key-123" ? reply('{"balance":"4.20","currency":"USD"}') : reply('{"error":"API key is required"}', 401));
    });
    vi.stubGlobal("fetch", f);
    const found = await discoverPanel("https://p.com/api/v3", "secret-key-123");
    expect(found.adapter.auth).toBe("bearer");
    expect(found.balance).toEqual({ balance: 4.2, currency: "USD" });
  });
});
