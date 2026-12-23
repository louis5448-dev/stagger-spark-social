import { z } from "zod";
import { isRecord, scalarText } from "./guards";
// Universal SMM panel API client. Works with the standard SMM API (v1, v2, v3 and most
// Perfect Panel / SmartPanel style variants). A request is sent as form POST first; if the
// panel does not understand it (404/405, HTML, "Incorrect request"), JSON POST and then GET
// are tried. Auth errors ("Invalid API key") stop immediately. Order placement only falls
// back when the panel clearly did not understand the request, so an order is never doubled.
export type PanelService = { service: string; name: string; category: string; type: string | null; rate: number; min: number; max: number; refill: boolean; cancel: boolean };

export class PanelError extends Error {
  constructor(message: string, public kind: "rejected" | "unknown") { super(message); }
}

type Mode = "form" | "json" | "get";
const MODES: Mode[] = ["form", "json", "get"];
export const panelAdapterSchema = z.object({ mode: z.enum(["form", "json", "get"]), auth: z.enum(["key", "api_key", "token", "bearer", "header"]), rest: z.boolean() });
export type PanelAdapter = z.infer<typeof panelAdapterSchema>;
const DEFAULT_ADAPTER: PanelAdapter = { mode: "form", auth: "key", rest: false };
const UA = "Mozilla/5.0 (compatible; StaggerlyPanelClient/2.0)";

/** Trims the URL and adds /api/v2 when only a domain was entered. */
export function normalizeApiUrl(raw: string) {
  const u = new URL(raw.trim());
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password || /^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[|.*\.local$)/i.test(u.hostname)) throw new Error("Use a public provider API URL");
  const path = u.pathname.replace(/\/+$/, "");
  if (path === "" || path === "/api") u.pathname = "/api/v2";
  else u.pathname = path;
  return u.toString();
}

// The panel did not understand the request shape, so another format may work.
class NotUnderstood extends Error {}
class AuthShape extends Error {}

function errorText(json: unknown): string | null {
  if (!isRecord(json)) return null;
  const o = json;
  const e = o["error"] ?? o["errors"] ?? (o["status"] === "error" || o["success"] === false ? o["message"] ?? "Request failed" : undefined);
  if (e === undefined || e === null || e === false || e === "") return null;
  return typeof e === "string" ? e : JSON.stringify(e);
}

async function once(apiUrl: string, apiKey: string, params: Record<string, string>, mode: Mode, timeoutMs: number, adapter: PanelAdapter = DEFAULT_ADAPTER): Promise<unknown> {
  const all = { ...params };
  if (!["bearer", "header"].includes(adapter.auth)) all[adapter.auth] = apiKey;
  const headers: Record<string, string> = { Accept: "application/json, text/plain, */*", "User-Agent": UA };
  if (adapter.auth === "bearer") headers["Authorization"] = `Bearer ${apiKey}`;
  if (adapter.auth === "header") headers["X-API-Key"] = apiKey;
  let url = apiUrl;
  if (adapter.rest) {
    const action = params["action"];
    const endpoint = action === "add" ? "orders" : action === "status" ? "orders/status" : action;
    url = `${apiUrl.replace(/\/$/, "")}/${endpoint ?? ""}`;
    delete all["action"];
  }
  let init: RequestInit = { method: "POST", headers, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) };
  if (mode === "form") { headers["Content-Type"] = "application/x-www-form-urlencoded"; init.body = new URLSearchParams(all); }
  else if (mode === "json") { headers["Content-Type"] = "application/json"; init.body = JSON.stringify(all); }
  else { const u = new URL(url); for (const [k, v] of Object.entries(all)) u.searchParams.set(k, v); url = u.toString(); init = { ...init, method: "GET" }; }

  let res: Response;
  try {
    res = await fetch(url, init);
    for (let redirects = 0; res.status >= 300 && res.status < 400; redirects++) {
      if (params["action"] === "add") throw new PanelError("Provider redirected an order request; verify its orders before retrying.", "unknown");
      const location = res.headers.get("Location");
      if (!location || redirects >= 2) throw new PanelError("Provider API redirect could not be followed. Use its final API URL.", "rejected");
      const target = normalizeApiUrl(new URL(location, url).toString());
      if (new URL(target).origin !== new URL(apiUrl).origin) throw new PanelError("Provider redirects to another host. Enter its final API URL to connect safely.", "rejected");
      url = target;
      res = await fetch(url, init);
    }
  } catch (error) {
    if (error instanceof PanelError) throw error;
    throw new PanelError("Could not reach the panel. Check its API URL and network access.", "unknown");
  }
  const text = (await res.text()).replace(/^\uFEFF/, "").trim();
  let json: unknown;
  try { json = JSON.parse(text); } catch {
    if (res.status === 401 || res.status === 403) throw new PanelError(`Panel refused access (HTTP ${res.status}). Check the API key and provider IP allowlist; provider-side protection may require approval.`, "rejected");
    if (res.status >= 500) throw new PanelError(`Panel replied with HTTP ${res.status}`, "unknown");
    if (params["action"] === "add" && res.status !== 404 && res.status !== 405) throw new PanelError("Unclear provider response; verify the order before retrying.", "unknown");
    throw new NotUnderstood(`HTTP ${res.status}, non-JSON reply`);
  }
  const err = errorText(json);
  if (err) {
    if (/incorrect request|unknown action|invalid action|method not allowed|not found/i.test(err)) throw new NotUnderstood(err);
    if (/(missing|required|no|empty).*(key|token)|(key|token).*(required|missing|not provided|is empty)|unauthenticated|authorization.*required/i.test(err)) throw new AuthShape("Authentication format not accepted");
    throw new PanelError(apiKey.length >= 8 ? err.replaceAll(apiKey, "[redacted]") : err, "rejected");
  }
  if (res.status === 404 || res.status === 405) throw new NotUnderstood(`HTTP ${res.status}`);
  if (!res.ok) throw new PanelError(`Panel replied with HTTP ${res.status}`, "unknown");
  return json;
}

async function call(apiUrl: string, apiKey: string, params: Record<string, string>, timeoutMs = 20000, adapter?: PanelAdapter): Promise<unknown> {
  let url: string;
  try { url = normalizeApiUrl(apiUrl); } catch { throw new PanelError("API URL is not valid", "rejected"); }
  if (adapter) return once(url, apiKey, params, adapter.mode, timeoutMs, adapter);
  let last = "";
  for (const mode of MODES) {
    try { return await once(url, apiKey, params, mode, timeoutMs); }
    catch (e) { if (e instanceof NotUnderstood) { last = e.message; continue; } throw e; }
  }
  throw new PanelError(`Panel did not accept the request in any supported format (${last}). Check the API URL from the panel's API page.`, "rejected");
}

const truthy = (v: unknown) => v === true || v === 1 || v === "1" || v === "true" || v === "yes";
const num = (v: unknown) => { const n = Number(typeof v === "string" ? v.replace(/[^0-9.\-eE]/g, "") : v); return Number.isFinite(n) ? n : NaN; };

/** Unwraps {data: ...} / {result: ...} / {response: ...} envelopes. */
function unwrap(j: unknown): unknown {
  let cur = j;
  for (let i = 0; i < 3 && isRecord(cur); i++) {
    const o: Record<string, unknown> = cur;
    const inner = o["data"] ?? o["result"] ?? o["response"];
    if (inner === undefined || inner === null) break;
    cur = inner;
  }
  return cur;
}

export function parseBalance(j: unknown) {
  const u = unwrap(j);
  const o: Record<string, unknown> = isRecord(u) ? u : {};
  return { balance: num(o["balance"] ?? o["funds"] ?? o["amount"]), currency: typeof o["currency"] === "string" ? o["currency"] : "" };
}

export function parseServices(j: unknown): PanelService[] {
  let list = unwrap(j);
  if (isRecord(list)) {
    const o: Record<string, unknown> = list;
    const inner = o["services"] ?? o["items"];
    list = Array.isArray(inner) ? inner : Object.entries(o).map(([k, v]) => (v && typeof v === "object" ? { service: k, ...v } : null)).filter(Boolean);
  }
  if (!Array.isArray(list)) throw new PanelError("Services list was not in a recognised format", "rejected");
  return list.flatMap((raw) => {
    if (!isRecord(raw)) return [];
    const s = raw;
    const id = scalarText(s["service"] ?? s["id"] ?? s["service_id"]);
    if (id === "") return [];
    const rate = num(s["rate"] ?? s["price"]);
    const min = num(s["min"]); const max = num(s["max"]);
    return [{
      service: id, name: scalarText(s["name"], `Service ${id}`), category: scalarText(s["category"], "Other"),
      type: scalarText(s["type"]) || null, rate: Number.isFinite(rate) ? rate : 0,
      min: Math.max(1, Number.isFinite(min) ? min : 1), max: Number.isFinite(max) && max > 0 ? max : 1000000,
      refill: truthy(s["refill"]), cancel: truthy(s["cancel"]),
    }];
  });
}

export function parseOrderId(j: unknown) {
  const u = unwrap(j);
  const o: Record<string, unknown> = isRecord(u) ? u : {};
  const id = scalarText(o["order"] ?? o["order_id"] ?? o["id"]);
  if (id === "") throw new PanelError("Panel did not return an order id", "unknown");
  return id;
}

export async function discoverPanel(url: string, key: string) {
  const normalized = normalizeApiUrl(url);
  const shapes: PanelAdapter[] = [
    ...MODES.map((mode) => ({ mode, auth: "key", rest: false } satisfies PanelAdapter)),
    ...["api_key", "token", "bearer", "header"].flatMap((auth) => {
      const parsed = panelAdapterSchema.shape.auth.parse(auth);
      return MODES.flatMap((mode) => [false, true].map((rest) => ({ mode, auth: parsed, rest } satisfies PanelAdapter)));
    }),
  ];
  const started = Date.now();
  for (const adapter of shapes) {
    if (Date.now() - started > 25000) break;
    try {
      const balance = parseBalance(await once(normalized, key, { action: "balance" }, adapter.mode, Math.min(8000, 26000 - (Date.now() - started)), adapter));
      if (!Number.isFinite(balance.balance)) continue;
      return { balance, adapter };
    } catch (error) {
      if (error instanceof NotUnderstood || error instanceof AuthShape) continue;
      throw error;
    }
  }
  throw new PanelError("No supported API format found. Check the provider API documentation.", "rejected");
}
export async function getBalance(url: string, key: string, adapter?: PanelAdapter) {
  return parseBalance(await call(url, key, { action: "balance" }, 20000, adapter));
}
export async function getServices(url: string, key: string, adapter?: PanelAdapter): Promise<PanelService[]> {
  return parseServices(await call(url, key, { action: "services" }, 30000, adapter));
}
export async function addOrder(url: string, key: string, service: string, link: string, quantity: number, comments?: string, adapter?: PanelAdapter) {
  return parseOrderId(await call(url, key, { action: "add", service, link, quantity: String(quantity), ...(comments ? { comments } : {}) }, 15000, adapter));
}
export async function getStatuses(url: string, key: string, orders: string[], adapter?: PanelAdapter) {
  const j = unwrap(await call(url, key, { action: "status", orders: orders.join(",") }, 20000, adapter));
  const out: Record<string, { status?: string; remains?: unknown; error?: string }> = {};
  if (!isRecord(j)) return out;
  for (const [order, v] of Object.entries(j)) {
    if (!isRecord(v)) continue;
    out[order] = {
      ...(v["status"] !== undefined && v["status"] !== null ? { status: scalarText(v["status"]) } : {}),
      ...(v["remains"] !== undefined ? { remains: v["remains"] } : {}),
      ...(typeof v["error"] === "string" ? { error: v["error"] } : {}),
    };
  }
  return out;
}
