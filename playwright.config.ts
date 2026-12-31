import { defineConfig } from "@playwright/test";
const PORT = 3100;
// The same app with WhatsApp hidden, as it runs online by default.
export const TELEGRAM_ONLY = 3101;
export default defineConfig({
  testDir: "tests/e2e", workers: 1, timeout: 120_000, expect: { timeout: 15_000 }, reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1280, height: 900 } },
  // Email goes to Supabase's local test mailbox, through the real SMTP code.
  webServer: [
    { command: `npx next start -p ${PORT}`, port: PORT, reuseExistingServer: false, env: { WHATSAPP_ENABLED: "true", SMTP_URL: "smtp://127.0.0.1:54325", EMAIL_FROM: "AFORS <afors@example.com>", APP_URL: `http://localhost:${PORT}` } },
    { command: `npx next start -p ${TELEGRAM_ONLY}`, port: TELEGRAM_ONLY, reuseExistingServer: false, env: { WHATSAPP_ENABLED: "", SMTP_URL: "smtp://127.0.0.1:54325", EMAIL_FROM: "AFORS <afors@example.com>", APP_URL: `http://localhost:${TELEGRAM_ONLY}` } },
  ],
});
