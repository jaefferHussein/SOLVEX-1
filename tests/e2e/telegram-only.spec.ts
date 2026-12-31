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

test("an older database is updated with one button", async ({ page }) => {
  await sql`drop table report_share_items, report_shares`;
  await sql`delete from questionnaire_templates where version > 1`;
  await sql`update questionnaire_templates set is_active = true`;
  await page.goto("/login");
  await page.getByLabel("Email").fill("jaeffer@example.com");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button").first().click();
  await expect(page.getByText("One update is waiting")).toBeVisible();
  await page.getByRole("button", { name: "Update now" }).click();
  await expect(page.getByText("One update is waiting")).toHaveCount(0);
  expect((await sql`select count(*)::int as n from questions q join questionnaire_templates t on t.id = q.template_id where t.is_active`)[0]!.n).toBe(26);
  await page.goto("/settings/questions");
  await expect(page.getByText("What are the IRO's peak hours? Select an option, or type your own answer.")).toBeVisible();
});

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
  for (const [q, a] of [["name of the IRO", "Ayat IRO"], ["Who is the owner", "Ato Bekele"], ["located", "Ayat"], ["service points and clerks", "2 and 4"], ["complete today", "System setup only"],
    ["started processing", "No"], ["peak hours", "Evening"], ["problems", "None"], ["cooperative", "Cooperative"], ["follow-up visit required", "Yes"], ["rate this visit", "5"]] as const) {
    await expect(last).toContainText(q);
    await page.getByLabel("Message", { exact: true }).fill(a);
    await page.getByRole("button", { name: "Send", exact: true }).click();
  }
  await chat.getByRole("button", { name: "Submit" }).last().click();
  await chat.getByRole("button", { name: "No, I'm finished" }).last().click();
  await expect(chat.getByText("Everything is submitted")).toBeVisible();
  await page.goto("/");
  await page.getByRole("link", { name: "Review, approve and send" }).click();
  await page.getByRole("link", { name: /Meron.*Ayat IRO/ }).click();
  await page.getByRole("button", { name: "Yes, confirm" }).click();
  await expect(page.getByText("We visited Ayat IRO (Ayat) on")).toContainText(/for a new IRO visit\. We set up the system\. We did not train the clerks on this visit\. The clerks have not started processing transactions with Afropay yet\. We encountered no problems or challenges\. A follow-up visit is required\. We rated the visit 5 out of 5\.$/);
  await expect(page.getByText(/simulated/i)).toHaveCount(0); // the free writer is a real feature
  await page.getByRole("button", { name: "Approve report" }).click();
  await expect(page.getByRole("link", { name: "Send to manager" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("1 approved, ready to send to your manager.")).toBeVisible();
  await page.getByRole("link", { name: "Send to manager" }).click();
  await expect(page.getByText("Email is not connected")).toBeVisible();
  await page.getByRole("button", { name: "Create link" }).click();
  const link = (await page.getByTestId("share-link").textContent())!;
  await page.getByLabel("Manager’s name").fill("Sara");
  await page.getByLabel("Telegram username").fill("https://t.me/sara_manager");
  await page.getByRole("button", { name: "Save manager" }).click();
  await expect(page.getByText("@sara_manager")).toBeVisible();
  const href = (await page.getByRole("link", { name: "Send to Sara in Telegram" }).getAttribute("href"))!;
  expect(href).toMatch(/^https:\/\/t\.me\/sara_manager\?text=Hello%20Sara/);
  expect(decodeURIComponent(href)).toContain(link);
  await page.getByText("Link for your manager").scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/send-free.png`, fullPage: true });
  // Connect the manager once, then send the PDF with one button
  await page.getByRole("button", { name: "Connect my manager" }).click();
  await page.goto((await page.getByTestId("connect-link").textContent())!);
  await page.getByRole("button", { name: "Press Start as this person" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await page.goto("/");
  await page.getByRole("link", { name: "Send to manager" }).click();
  await expect(page.getByText("The report arrives as a PDF.")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/send-chat.png`, fullPage: true });
  await page.getByRole("button", { name: "Send PDF to Sara" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await page.goto("/");
  await expect(page.getByText("All team reports received")).toHaveCount(0); // nothing left to do
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  expect((await sql`select kind from notifications where read_at is null`).map((n) => n.kind)).toEqual(["manager_connected"]); // no report reminders

  // Unsent work stays on the page, also the next day, until it is sent
  await sql`update assignments set assignment_date = assignment_date - 1`;
  await sql`update reports set status = 'approved'`;
  await page.goto("/");
  await expect(page.getByText("1 approved, ready to send to your manager.")).toBeVisible();

  // The X hides a reminder without deleting anything
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/home-x.png` });
  await page.getByRole("button", { name: "Hide this reminder" }).click();
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  await sql`update assignments set completed_at = null`; // something changed, so it is worth a look again
  await page.reload();
  await sql`update assignment_members set status = 'in_progress'`;
  await page.reload();
  await page.getByRole("button", { name: "Remove this reminder" }).click(); // pending: hide or cancel
  await expect(page.getByText("Still waiting for Meron.")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pending-x.png` });
  await page.getByRole("button", { name: "Cancel the visit" }).click();
  await expect(page.getByRole("heading", { name: "Are you sure you want to cancel this visit?" })).toBeVisible();
  await page.getByRole("button", { name: "No, keep it" }).click();
  await page.getByRole("button", { name: "Remove this reminder" }).click();
  await page.getByRole("button", { name: "Hide from Home" }).click();
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  await sql`update assignment_members set status = 'submitted'`;
  await sql`update assignments set completed_at = now()`;

  // The overall report goes to the connected manager
  await page.goto("/overview");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Send to Sara" }).click();
  await expect(page.getByText("The overall report is on its way to Sara.")).toBeVisible();
  await expect.poll(async () => (await sql`select status from jobs where kind = 'send_overview'`)[0]?.status).toBe("done");

  // Deleting always asks first
  await page.goto("/reports");
  await page.getByRole("checkbox", { name: "Select Meron's report" }).check();
  await page.getByRole("button", { name: "Delete (1)" }).click();
  await expect(page.getByRole("heading", { name: "Are you sure you want to delete this report?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/delete.png` });
  await page.getByRole("button", { name: "Cancel" }).click();
  expect((await sql`select count(*)::int as n from reports`)[0]!.n).toBe(1);
  await page.getByRole("link", { name: /Meron.*Ayat IRO/ }).click();
  await page.getByRole("button", { name: "Delete report" }).click();
  await page.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByText("No reports yet")).toBeVisible();
  expect((await sql`select count(*)::int as n from submissions`)[0]!.n).toBe(0);

  // Change the login password: the old one stops working, the new one works
  await page.goto("/settings");
  const change = async (current: string, next: string, again = next) => {
    await page.getByLabel("Current password").fill(current);
    await page.getByLabel("New password", { exact: true }).fill(next);
    await page.getByLabel("New password again").fill(again);
    await page.getByRole("button", { name: "Change password" }).click();
  };
  const alert = page.locator("form").getByRole("alert");
  await change("correct-horse-battery", "a-brand-new-password", "a-brand-new-passwort");
  await expect(alert).toHaveText("The two new passwords are not the same.");
  await change("wrong-wrong-wrong", "a-brand-new-password");
  await expect(alert).toHaveText("The current password is not correct.");
  await change("correct-horse-battery", "short");
  await expect(alert).toHaveText("The new password needs at least 10 characters.");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/password.png`, fullPage: true });
  await change("correct-horse-battery", "a-brand-new-password");
  await expect(page.getByText("Your password is changed.")).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/login/);
  await page.getByLabel("Email").fill("jaeffer@example.com");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("The email or password is not correct.")).toBeVisible();
  await page.getByLabel("Email").fill("jaeffer@example.com");
  await page.getByLabel("Password").fill("a-brand-new-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: /^Today, / })).toBeVisible();
});
