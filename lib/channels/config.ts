export type Provider = "whatsapp" | "telegram" | "email" | "ai";
const NEEDED: Record<Provider, string[]> = {
  whatsapp: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"],
  telegram: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_BOT_USERNAME", "TELEGRAM_WEBHOOK_SECRET"],
  email: ["SMTP_URL", "EMAIL_FROM"],
  ai: ["ANTHROPIC_API_KEY"],
};
export const missingEnv = (p: Provider) => NEEDED[p].filter((k) => !process.env[k]);
export const isLive = (p: Provider) => missingEnv(p).length === 0;
/** WhatsApp is hidden unless WHATSAPP_ENABLED=true. Telegram is the only chat channel by default. */
export const whatsappOn = () => process.env.WHATSAPP_ENABLED === "true";
export const simulatorEnabled = () => (whatsappOn() && !isLive("whatsapp")) || !isLive("telegram");
