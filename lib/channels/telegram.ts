import crypto from "node:crypto";
import { PermanentError } from "../jobs";
import type { OutMessage } from "../types";
import type { ParsedWebhook } from "./types";

export const telegramCall = (method: string, body: Record<string, unknown>) =>
  request(method, { headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function request(method: string, init: { headers?: Record<string, string>; body: string | FormData }): Promise<Record<string, unknown>> {
  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    ...init,
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  if (!data.ok) {
    const message = `Telegram: ${data.description ?? `HTTP ${res.status}`}`;
    // 400 bad request, 401 bad token, 403 blocked by the person: a retry will not help.
    if ([400, 401, 403].includes(res.status)) throw new PermanentError(message);
    throw new Error(message);
  }
  return (data.result ?? {}) as Record<string, unknown>;
}

export function telegramPayload(chatId: string, out: OutMessage) {
  const rows = (out.buttons ?? []).map((b) => [{ text: b.label, callback_data: b.id }]);
  return { chat_id: chatId, text: out.text.slice(0, 4096), ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) };
}

export async function sendTelegram(chatId: string, out: OutMessage): Promise<string> {
  const result = await telegramCall("sendMessage", telegramPayload(chatId, out));
  return `${chatId}:${result.message_id}`;
}

/** Telegram's limit for the text under a file is 1,024 characters. */
export async function sendTelegramPdf(chatId: string, pdf: Buffer, fileName: string, caption: string): Promise<void> {
  const form = new FormData();
  form.set("chat_id", chatId);
  form.set("caption", caption.slice(0, 1024));
  form.set("document", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), fileName);
  await request("sendDocument", { body: form });
}

export function verifyTelegramSecret(header: string | null): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const a = Buffer.from(secret), b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

type TgUser = { id: number; username?: string };
type TgUpdate = {
  update_id: number;
  message?: { chat: { id: number; type: string }; from?: TgUser; text?: string };
  callback_query?: { id: string; from: TgUser; data?: string; message?: { chat: { id: number; type: string } } };
};

export function parseTelegram(body: unknown): ParsedWebhook {
  const u = body as TgUpdate;
  const chat = u.message?.chat ?? u.callback_query?.message?.chat;
  // Private chats only: a report must never be mixed up with a group conversation.
  if (!u?.update_id || !chat || chat.type !== "private") return { messages: [], statuses: [] };
  return {
    messages: [{
      channel: "telegram", eventId: String(u.update_id), from: String(chat.id),
      username: (u.message?.from ?? u.callback_query?.from)?.username,
      text: u.message?.text, action: u.callback_query?.data, callbackId: u.callback_query?.id,
    }],
    statuses: [],
  };
}
