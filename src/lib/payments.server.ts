import { createHash, timingSafeEqual } from "node:crypto";
import { TELEGRAM_ADMIN_ID } from "./payments";
export function webhookSecret() {
 const token = process.env['TELEGRAM_BOT_TOKEN'];
 if (!token) throw new Error("Telegram bot is not configured");
 return createHash("sha256").update(`staggerly-payment:${token}`).digest("hex");
}
export function validWebhookSecret(value: string) {
 const expected = Buffer.from(webhookSecret()); const actual = Buffer.from(value);
 return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export async function telegramCall(method: string, body: Record<string, unknown>) {
 const token = process.env['TELEGRAM_BOT_TOKEN'];
 if (!token) throw new Error("Telegram bot is not configured");
 let response: Response;
 try { response = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) }); }
 catch { throw new Error("Telegram could not be reached. Use the Deposits tab."); }
 const payload: unknown = await response.json();
 if (!response.ok || !payload || typeof payload !== "object" || !("ok" in payload) || payload.ok !== true) throw new Error("Telegram rejected the request. Check the bot token and start the bot.");
 return true;
}
export async function notifyDeposit(id: string, amount: number, utr: string) {
 await telegramCall("sendMessage", { chat_id: TELEGRAM_ADMIN_ID, text: `Payment request\nAmount: ₹${amount.toFixed(2)}\nUTR: ${utr}\nRequest: ${id}\nVerify receipt in your bank before approving.`, reply_markup: { inline_keyboard: [[{ text: "Approve", callback_data: `approve:${id}` }, { text: "Reject", callback_data: `reject:${id}` }]] } });
}
