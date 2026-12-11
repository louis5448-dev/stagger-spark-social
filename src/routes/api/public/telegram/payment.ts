import { createFileRoute } from "@tanstack/react-router";
import { authorizedTelegram, callbackDecision, telegramUpdateSchema, TELEGRAM_ADMIN_ACCOUNT } from "@/lib/payments";
export const Route = createFileRoute("/api/public/telegram/payment")({ server: { handlers: { POST: async ({ request }) => {
 const { validWebhookSecret, telegramCall } = await import("@/lib/payments.server");
 try { if (!validWebhookSecret(request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "")) return new Response("Unauthorized", { status: 401 }); }
 catch { return new Response("Not configured", { status: 503 }); }
 let body: unknown;
 try { body = await request.json(); } catch { return new Response("Invalid request", { status: 400 }); }
 const parsed = telegramUpdateSchema.safeParse(body);
 if (!parsed.success) return new Response("Invalid request", { status: 400 });
 const callback = parsed.data.callback_query;
 if (!callback) return Response.json({ ok: true });
 if (!authorizedTelegram(callback.from.id, callback.message.chat.id)) return new Response("Forbidden", { status: 403 });
 const decision = callbackDecision(callback.data);
 if (!decision) return new Response("Invalid action", { status: 400 });
 const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
 const { data: status, error } = await supabaseAdmin.rpc("review_payment_deposit", { _id: decision.id, _actor_id: TELEGRAM_ADMIN_ACCOUNT, _approve: decision.approve });
 if (error) return new Response("Review unavailable", { status: 503 });
 try {
 await telegramCall("answerCallbackQuery", { callback_query_id: callback.id, text: `Payment ${status}` });
 await telegramCall("editMessageReplyMarkup", { chat_id: callback.message.chat.id, message_id: callback.message.message_id, reply_markup: { inline_keyboard: [] } });
 } catch { /* The atomic review is committed; duplicate delivery is safe. */ }
 return Response.json({ ok: true });
} } } });
