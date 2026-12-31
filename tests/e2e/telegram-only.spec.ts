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
  await expect(page.getByRole("link", { name: "New IRO visit" })).toBeVisible();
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

  // The free path to the end: answer, approve, share a link, mark as sent
  await page.goto("/simulator");
  await page.getByRole("link", { name: "Meron Telegram" }).click();
  const chat = page.getByTestId("chat");
  const last = chat.locator("div.items-start p").last();
  await chat.getByRole("button", { name: "Start" }).last().click();
  for (const [q, a] of [["name of the IRO", "Ayat IRO"], ["owner's name", "Ato Bekele"], ["located", "Ayat"], ["service points", "2"], ["clerks work", "4"], ["do today", "Orchestrated the system only"],
    ["started using", "No"], ["peak hours", "Evening"], ["problems", "None"], ["supportive", "Best"], ["follow-up needed", "Yes"], ["Rate this", "5"]] as const) {
    await expect(last).toContainText(q);
    await page.getByLabel("Message", { exact: true }).fill(a);
    await page.getByRole("button", { name: "Send", exact: true }).click();
  }
  await chat.getByRole("button", { name: "Submit" }).last().click();
  await chat.getByRole("button", { name: "No, I'm finished" }).last().click();
  await expect(chat.getByText("Everything is submitted")).toBeVisible();
  await page.goto("/");
  await page.getByRole("link", { name: /Meron.*Ayat IRO/ }).click();
  await page.getByRole("button", { name: "Yes, confirm" }).click();
  await expect(page.getByText("Meron visited Ayat IRO (Ayat) on")).toContainText(/for a new IRO visit\. The system was orchestrated\. The clerks were not trained on this visit\. The clerks have not started using Afropay for transactions yet\. No problems or challenges were reported\. A follow-up is needed\. The visit was rated 5 out of 5\.$/);
  await expect(page.getByText(/simulated/i)).toHaveCount(0); // the free writer is a real feature
  await page.getByRole("button", { name: "Approve report" }).click();
  await page.getByRole("link", { name: "Send to manager" }).click();
  await expect(page.getByText("Email is not connected")).toBeVisible();
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByTestId("share-link")).toBeVisible();
  await page.getByRole("button", { name: "I sent the link to my manager" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await page.goto("/");
  await expect(page.getByText("All team reports received")).toHaveCount(0); // nothing left to do
});
