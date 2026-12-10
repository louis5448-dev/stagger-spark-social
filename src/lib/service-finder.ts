import { guessMetric } from "./curves";
import { poolCompatible } from "./service-pool";
export type FinderService = { id: string; panel_id: string; name: string; category: string; platform: string | null; type: string | null; min_qty: number; max_qty: number; rate: number; refill: boolean; costInr: number | null };
export function serviceEvidence(name: string, quantity: number) {
  const start = /(?:start(?: time)?[:\s-]*)(\d+(?:\s*[-–]\s*\d+)?\s*(?:sec(?:onds)?|min(?:utes)?|h(?:ours)?))/i.exec(name)?.[1] ?? (/instant/i.test(name) ? "Instant (provider claim)" : null);
  const speed = /(?:speed[:\s-]*)([\d.,]+)\s*([km])?\s*(?:\/|per\s*)(day|hour|minute|h|d|min)/i.exec(name);
  const count = speed?.[1] ? Number(speed[1].replaceAll(",", "")) * (speed[2]?.toLowerCase() === "k" ? 1000 : speed[2]?.toLowerCase() === "m" ? 1000000 : 1) : null;
  const unit = speed?.[3]?.toLowerCase();
  const minutes = count && count > 0 ? quantity / count * (unit === "day" || unit === "d" ? 1440 : unit === "hour" || unit === "h" ? 60 : 1) : null;
  return { start, minutes, retentionClaim: /non[- ]?drop|no drop|lifetime|high retention/i.test(name), fastClaim: /instant|fast|high speed/i.test(name) };
}
export function rankServices(services: FinderService[], input: { quantity: number; metric: string; priority: string }) {
  return services.filter((s) => guessMetric(s.name) === input.metric && s.min_qty <= input.quantity && s.max_qty >= input.quantity && s.costInr !== null).map((service) => {
    const evidence = serviceEvidence(`${service.name} ${service.category}`, input.quantity);
    const score = input.priority === "fast" ? (evidence.fastClaim ? 20 : 0) + (evidence.minutes !== null ? 10 / (1 + evidence.minutes) : 0) : input.priority === "retention" ? (evidence.retentionClaim ? 20 : 0) + (service.refill ? 10 : 0) : 0;
    return { ...service, evidence, score };
  }).toSorted((a, b) => b.score - a.score || (a.costInr ?? Infinity) - (b.costInr ?? Infinity));
}
export function recommendedPool<T extends FinderService>(ranked: T[]) {
  const primary = ranked[0];
  if (!primary) return [];
  const candidates = ranked.filter((s) => s.id !== primary.id && poolCompatible(primary, s));
  const diverse = candidates.toSorted((a, b) => Number(a.panel_id === primary.panel_id) - Number(b.panel_id === primary.panel_id));
  return [primary, ...diverse.slice(0, 2)];
}
