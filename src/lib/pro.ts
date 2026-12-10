// Client-safe Pro workspace rules: bundle shape and provider-cost estimate.
import { z } from "zod";
import { METRIC_IDS } from "./curves";

export const bundleItemSchema = z.object({
  metric: z.enum(METRIC_IDS),
  serviceId: z.string().uuid(),
  backupIds: z.array(z.string().uuid()).max(2).default([]),
});
export const bundleItemsSchema = z.array(bundleItemSchema).min(1).max(METRIC_IDS.length);
export type BundleItem = z.infer<typeof bundleItemSchema>;

export function parseBundleItems(raw: unknown): BundleItem[] {
  const r = bundleItemsSchema.safeParse(raw);
  return r.success ? r.data : [];
}

/** Provider rates are per 1,000 in the panel's own currency. Pro orders never touch the Staggerly wallet. */
export function providerCost(quantity: number, ratePer1000: number) {
  return Math.round(((quantity * ratePer1000) / 1000) * 10000) / 10000;
}
