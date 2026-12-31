import { after } from "next/server";
import { handleInbound } from "@/lib/conversation";
import { isLive } from "@/lib/channels/config";
import { parseTelegram, telegramCall, verifyTelegramSecret } from "@/lib/channels/telegram";
import { runJobs } from "@/lib/jobs";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (!verifyTelegramSecret(req.headers.get("x-telegram-bot-api-secret-token"))) return new Response("Forbidden", { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body) return new Response("Bad request", { status: 400 });
  const { messages } = parseTelegram(body);
  for (const m of messages) await handleInbound(m); // an error returns 500, and Telegram delivers it again
  after(async () => {
    if (isLive("telegram")) {
      // Stops the loading animation on the tapped button. Not important if it fails.
      for (const m of messages) if (m.callbackId) await telegramCall("answerCallbackQuery", { callback_query_id: m.callbackId }).catch(() => {});
    }
    await runJobs();
  });
  return Response.json({ ok: true });
}
