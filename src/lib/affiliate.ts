import { z } from "zod";

export const REFERRAL_STORAGE = "staggerly-referral";
export const referralCode = z.string().regex(/^[a-f0-9]{24}$/);
export const affiliateAmount = z.number().finite().positive().max(1000000).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.000001, "Use at most two decimal places");
export const withdrawalSchema = z.object({ amount: affiliateAmount.min(200, "Minimum withdrawal is ₹200"), upi: z.string().trim().max(100).regex(/^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$/, "Enter a valid UPI ID"), requestId: z.uuid() });
export const transferSchema = z.object({ amount: affiliateAmount, requestId: z.uuid() });
export const reviewWithdrawalSchema = z.discriminatedUnion("paid", [
  z.object({ id: z.uuid(), paid: z.literal(true), reference: z.string().trim().min(1, "Payout reference required").max(150) }),
  z.object({ id: z.uuid(), paid: z.literal(false) }),
]);
const referral = z.object({ user_id: z.string(), referrer_id: z.string(), code: z.string(), email: z.string().nullable(), approved_count: z.number(), deposit_total: z.number(), commission_total: z.number(), created_at: z.string() });
export const affiliateDashboardSchema = z.object({
  code: z.string(), available: z.number(), joined: z.number(), earned: z.number(), pending: z.number(), transferred: z.number(), paid: z.number(), accounts: z.number(), withdrawal_count: z.number(),
  referrals: z.array(referral),
  withdrawals: z.array(z.object({ id: z.string(), user_id: z.string(), amount: z.number(), upi_id: z.string(), status: z.enum(["pending", "paid", "rejected"]), payout_reference: z.string().nullable(), created_at: z.string() })),
});
export type AffiliateDashboard = z.infer<typeof affiliateDashboardSchema>;