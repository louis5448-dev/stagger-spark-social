/** Bounded recovery delay; owner explicitly opted into ambiguous-outcome retry risk. */
export function refusalRetryAt(now: number, attempts: number, maxRetries: number) {
  const minutes = Math.min(15, Math.max(1, attempts - maxRetries));
  return new Date(Math.ceil((now + minutes * 60000) / 60000) * 60000).toISOString();
}