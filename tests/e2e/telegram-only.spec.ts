import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { TELEGRAM_ONLY } from "../../playwright.config";

const url = fs.readFileSync(".env.local", "utf8").match(/^DATABASE_URL=(.*)$/m)![1]!;
if (!/@(127\.0\.0\.1|localhost):/.test(url)) throw new Error("This test erases data. It only runs against a local database.");
const sql = postgres(url, { onnotice: () => {} });
test.use({ baseURL: `http://localhost:${TELEGRAM_ONLY}` });

test.beforeAll(async () => {
  await sql`truncate report_shares, assignments, iros, team_members, notifications, jobs, inbound_events, settings, integrations, audit_log cascade`;
  await sql`delete from auth.users where email = 'jaeffer@example.com'`;
  execFileSync("npx", ["tsx", "--env-file=.env.local", "scripts/create-admin.ts", "jaeffer@example.com", "Jaeffer"], { env: { ...process.env, ADMIN_PASSWORD: "correct-horse-battery" } });
  // Someone saved earlier with a WhatsApp number only, and someone on Telegram who once preferred WhatsApp.
  await sql`insert into team_members (full_name, whatsapp_number, whatsapp_consent_at) values ('Old Number', '+251911234567', now())`;
  await sql`insert into team_members (full_name, whatsapp_number, whatsapp_consent_at, preferred_channel, telegram_chat_id) values ('Meron', '+251911234568', now(), 'whatsapp', '7001')`;
});
test.afterAll(() => sql.end());

test("WhatsApp is hidden everywhere and Telegram still works", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("jaeffer@example.com");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button").first().click();
  await expect(page.getByRole("link", { name: "NEW IRO" })).toBeVisible();
  for (const p of ["/", "/members", "/settings", "/simulator", "/assignments/new", "/assignments", "/reports", "/notifications"]) {
    await page.goto(p);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/whatsapp/i);
  }
  await page.goto("/members");
  await page.getByRole("button", { name: "Add New Member" }).click();
  await expect(page.getByLabel("Full name")).toBeVisible();
  await expect(page.getByRole("dialog")).not.toContainText(/whatsapp|preferred channel/i);

  await page.goto("/assignments/new");
  await page.getByRole("checkbox", { name: "Old Number" }).check();
  await expect(page.getByText("Connect Telegram first for Old Number.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Preview/ })).toBeDisabled();
  await page.getByRole("checkbox", { name: "Old Number" }).uncheck();
  await page.getByRole("checkbox", { name: "Meron" }).check();
  await page.getByRole("button", { name: /^Preview/ }).click();
  await page.getByRole("button", { name: "Confirm and send" }).click();
  await expect(page).toHaveURL(/\/assignments\/[0-9a-f-]{36}/);
  await expect(page.locator("main")).not.toContainText(/whatsapp/i);
  await expect.poll(async () => (await sql`select channel, status from messages`).map((m) => `${m.channel} ${m.status}`)).toEqual([expect.stringMatching(/^telegram (sent|delivered)$/)]);
});
