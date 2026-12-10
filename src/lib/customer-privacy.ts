export function publicLog(message: string, kind: string, level: string) {
  if (kind === "sync") return "Service availability updated.";
  if (level === "error") return "Delivery needs attention. Support can check this order.";
  if (level === "warning") return "A batch is being retried safely.";
  if (kind === "run") return "Batch delivery status updated.";
  if (/refund/i.test(message)) return "A refund was recorded. See your wallet history.";
  if (/finished/i.test(message))
    return "All scheduled batches have been submitted. Fulfillment updates appear separately.";
  return "Order status updated.";
}
