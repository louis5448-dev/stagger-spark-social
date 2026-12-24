import { guessMetric } from "./curves";
export type PoolService = {
  id: string;
  panel_id: string;
  service_id: string;
  min_qty: number;
  max_qty: number;
};
export function rotatePool<T>(members: T[], seq: number): T[] {
  if (!members.length) return [];
  const start = Math.max(0, seq - 1) % members.length;
  return [...members.slice(start), ...members.slice(0, start)];
}
export function collisionDelay(now: number, jitter: number) {
  return new Date(now + 60000 + Math.min(1, Math.max(0, jitter)) * 30000).toISOString();
}
export function activeLinkCollision(message: string) {
  return /active order.*link|active order.*same|already.*(order|progress).*link|active order/i.test(
    message,
  );
}
/** One persisted claim per attempt; no long retry loop inside a cron invocation. */
export function recoveryMember<T>(members: T[], attempts: number): T | undefined {
  const sequence = members.length > 2 ? [0, 0, 0, 1, 0, 1, 2] : members.length > 1 ? [0, 0, 0, 1, 0, 1] : [0];
  const position = Math.max(0, attempts - 1) % sequence.length;
  return members[sequence[position] ?? 0];
}
export async function dispatchPool<T>(
  members: T[],
  send: (member: T) => Promise<string>,
  isCollision: (error: unknown) => boolean,
  retries = 2,
  beforeRetry: () => Promise<void> = () => Promise.resolve(),
) {
  let last: unknown = new Error("No compatible delivery service");
  for (const member of members) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return { orderId: await send(member), member };
      } catch (error) {
        if (!isCollision(error)) throw error;
        last = error;
        if (attempt < retries) await beforeRetry();
      }
    }
  }
  throw last;
}

export function poolCompatible(
  primary: {
    name: string;
    platform: string | null;
    type: string | null;
    min_qty: number;
    max_qty: number;
  },
  candidate: {
    name: string;
    platform: string | null;
    type: string | null;
    min_qty: number;
    max_qty: number;
  },
  quantity?: number,
) {
  return (
    primary.platform === candidate.platform &&
    primary.type === candidate.type &&
    guessMetric(primary.name) === guessMetric(candidate.name) &&
    candidate.min_qty <= primary.min_qty &&
    candidate.max_qty >= primary.max_qty &&
    (quantity === undefined || (quantity >= candidate.min_qty && quantity <= candidate.max_qty))
  );
}
