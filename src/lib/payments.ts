import { z } from "zod";
export const PAYMENT_UPI_ID = "9997460917@ybl";
export const TELEGRAM_ADMIN_ID = 8535088861;
export const TELEGRAM_ADMIN_ACCOUNT = "bacd8d81-4e6b-4e0a-a04f-1d661c296962";
export const depositSchema = z.object({ amount: z.number().positive().max(1000000).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001, "Use at most two decimal places"), utr: z.string().trim().regex(/^\d{12}$/, "Enter the 12-digit bank UTR") });
export const reviewSchema = z.object({ id: z.string().uuid(), approve: z.boolean() });
export const telegramUpdateSchema = z.object({ callback_query: z.object({ id: z.string().max(200), from: z.object({ id: z.number().int() }), data: z.string().max(100), message: z.object({ message_id: z.number().int(), chat: z.object({ id: z.number().int() }) }) }).optional() });
export function authorizedTelegram(sender: number, chat: number) { return sender === TELEGRAM_ADMIN_ID && chat === TELEGRAM_ADMIN_ID; }
export function callbackDecision(value: string) {
 const match = /^(approve|reject):(.+)$/.exec(value);
 if (!match) return null;
 const parsed = reviewSchema.safeParse({ id: match[2], approve: match[1] === "approve" });
 return parsed.success ? parsed.data : null;
}
