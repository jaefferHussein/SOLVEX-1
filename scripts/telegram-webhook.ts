// Tells Telegram where to deliver messages. Run once after deploying: npm run telegram:webhook
import { missingEnv } from "../lib/channels/config";
import { telegramCall } from "../lib/channels/telegram";
const missing = missingEnv("telegram");
if (missing.length || !process.env.APP_URL?.startsWith("https://")) { console.error(`Set these first: ${[...missing, "APP_URL (must start with https://)"].join(", ")}`); process.exit(1); }
await telegramCall("setWebhook", { url: `${process.env.APP_URL}/api/webhooks/telegram`, secret_token: process.env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ["message", "callback_query"] });
console.log("Telegram webhook is set.");
