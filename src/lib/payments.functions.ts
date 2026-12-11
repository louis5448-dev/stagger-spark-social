import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { depositSchema, reviewSchema, TELEGRAM_ADMIN_ID } from "./payments";
import { z } from "zod";
async function checkAdmin(client: typeof import("@/integrations/supabase/client").supabase, userId: string) {
 const { data, error } = await client.rpc("has_role", { _user_id: userId, _role: "admin" });
 if (error || data !== true) throw new Error("Admin access required");
}
export const listDeposits = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
 const { data, error } = await context.supabase.from("payment_deposits").select("id,user_id,amount,utr,status,created_at,reviewed_at").order("created_at", { ascending: false }).limit(100);
 if (error) throw new Error("Could not load deposits");
 return data;
});
export const submitDeposit = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(d => depositSchema.parse(d)).handler(async ({ data, context }) => {
 const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
 const { data: id, error } = await supabaseAdmin.rpc("submit_payment_deposit", { _user_id: context.userId, _amount: data.amount, _utr: data.utr });
 if (error || !id) throw new Error(error?.code === "23505" ? "This UTR has already been submitted" : "Could not submit payment. Check your account and amount.");
 const { notifyDeposit } = await import("./payments.server");
 let notified = true;
 try { await notifyDeposit(id, data.amount, data.utr); } catch { notified = false; }
 return { id, notified };
});
export const reviewDeposit = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(d => reviewSchema.parse(d)).handler(async ({ data, context }) => {
 await checkAdmin(context.supabase, context.userId);
 const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
 const { data: status, error } = await supabaseAdmin.rpc("review_payment_deposit", { _id: data.id, _actor_id: context.userId, _approve: data.approve });
 if (error) throw new Error("Could not review deposit");
 return status;
});
export const setupPaymentBot = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(d => z.object({ origin: z.string().url().max(300) }).parse(d)).handler(async ({ context, data }) => {
 await checkAdmin(context.supabase, context.userId);
 const url = new URL(data.origin);
 if (url.protocol !== "https:" || url.username || url.password) throw new Error("Use your public HTTPS site address");
 const { telegramCall, webhookSecret } = await import("./payments.server");
 await telegramCall("setWebhook", { url: `${url.origin}/api/public/telegram/payment`, secret_token: webhookSecret(), allowed_updates: ["callback_query"] });
 await telegramCall("sendMessage", { chat_id: TELEGRAM_ADMIN_ID, text: "Staggerly payment alerts connected. Verify funds in your bank before approving a request." });
 return { ok: true };
});
