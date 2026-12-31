import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { expect, request, test, type Page } from "@playwright/test";
import postgres from "postgres";

const env = Object.fromEntries(fs.readFileSync(".env.local", "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
if (!/@(127\.0\.0\.1|localhost):/.test(env.DATABASE_URL!)) throw new Error("This test erases data. It only runs against a local database.");
const sql = postgres(env.DATABASE_URL!, { onnotice: () => {} });
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

test.beforeAll(async () => {
  await sql`truncate report_shares, assignments, iros, team_members, notifications, jobs, inbound_events, settings, integrations, audit_log cascade`;
  await sql`delete from auth.users where email = 'jaeffer@example.com'`;
  execFileSync("npx", ["tsx", "--env-file=.env.local", "scripts/create-admin.ts", "jaeffer@example.com", "Jaeffer"], { env: { ...process.env, ADMIN_PASSWORD: "correct-horse-battery" } });
  await fetch("http://127.0.0.1:54324/api/v1/messages", { method: "DELETE" });
});
test.afterAll(() => sql.end());

const ANSWERS: Record<string, string> = {
  "Who is the owner": "Ato Bekele", "How many service points and clerks": "2 service points and 4 clerks", "What work did you complete": "System setup and clerk training",
  "How did the training go": "The clerks can use it alone", "Have the clerks started": "Yes", "How many transactions": "3", "total value": "1,500", "peak hours": "I don't know", "What problems": "Internet is slow",
  "How cooperative": "Very cooperative", "Is a follow-up": "No", "How would you rate": "4 - Very good",
};
const answerFor = (question: string, own: Record<string, string>) => {
  const hit = Object.entries({ ...ANSWERS, ...own }).find(([k]) => question.includes(k));
  if (!hit) throw new Error(`No answer for: ${question}`);
  return hit[1];
};

async function phone(page: Page, name: string, channel: string, own: Record<string, string>) {
  await page.goto("/simulator");
  await page.getByRole("link", { name: `${name} ${channel}` }).click();
  const chat = page.getByTestId("chat");
  await chat.getByRole("button", { name: "Start" }).last().click();
  const lastText = async () => (await chat.locator("div.items-start p").last().textContent()) ?? "";
  let before = "";
  for (let i = 0; i < 25; i++) {
    // Messages arrive one after another; wait for the next question or the end of the summary.
    await expect.poll(async () => { const t = await lastText(); return t !== before && /^(Who|How|What|Where|Were|Is|Have|When|Rate) /.test(t); }).toBe(true);
    before = await lastText();
    if (before.includes("Is everything correct")) break;
    await page.getByLabel("Message", { exact: true }).fill(answerFor(before, own));
    await page.getByRole("button", { name: "Send", exact: true }).click();
  }
  await chat.getByRole("button", { name: "Submit" }).last().click();
  await chat.getByRole("button", { name: "No, I'm finished" }).last().click();
  await expect(chat.getByText("Everything is submitted")).toBeVisible();
}

test("a full day with three people, from assignment to the manager's mailbox", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("400")) errors.push(m.text()); });

  // Nobody gets in without a login
  await page.goto("/reports");
  await expect(page).toHaveURL(/login/);
  await page.getByLabel("Email").fill("jaeffer@example.com");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert").first()).toHaveText(/not correct/);
  await page.getByLabel("Email").fill("jaeffer@example.com");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: /^Today, / })).toBeVisible();

  // Register members with the Add New Member button
  await page.getByRole("link", { name: "Team Members" }).click();
  await page.getByRole("button", { name: "Add New Member" }).click();
  await page.getByLabel("Full name").fill("Temesgen");
  await page.getByLabel("WhatsApp number").fill("12");
  await page.getByRole("button", { name: "Save member" }).click();
  await expect(page.getByText(/country code/)).toBeVisible();
  await page.getByLabel("WhatsApp number").fill("0911 234 567");
  await page.getByLabel(/agreed to receive/).check();
  await page.getByRole("button", { name: "Save member" }).click();
  await expect(page.getByText("+251911234567")).toBeVisible();
  await page.getByRole("button", { name: "Add New Member" }).click();
  await page.getByLabel("Full name").fill("Meron");
  await page.getByRole("button", { name: "Save member" }).click();
  const meron = page.getByRole("listitem").filter({ hasText: "Meron" });
  await meron.getByRole("button", { name: /invite link/ }).click();
  await meron.getByRole("link", { name: "Open the link here" }).click();
  await page.getByRole("button", { name: "Press Start as this person" }).click();
  await expect(page.getByText("Telegram is connected.")).toBeVisible();
  await page.goto("/members");
  await expect(page.getByRole("listitem").filter({ hasText: "Meron" })).toContainText("Telegram: connected");
  await shot(page, "members");

  await page.goto("/settings");
  await page.getByLabel("Manager’s name").fill("Sara Manager");
  await page.getByLabel("Manager’s email").fill("manager@example.com");
  await page.getByRole("button", { name: "Save manager" }).click();
  await expect(page.getByText("Sara Manager is saved as your manager.")).toBeVisible();
  await shot(page, "settings");

  // NEW IRO, three people, no location asked
  await page.goto("/");
  await page.getByRole("link", { name: "New IRO visit" }).click();
  for (const n of [/Jaeffer/, /Temesgen/, /Meron/]) await page.getByRole("checkbox", { name: n }).check();
  await expect(page.getByText("Internal report: answer inside EXM.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Temesgen" }).getByRole("checkbox", { name: "Telegram" })).toBeDisabled();
  await shot(page, "new-assignment");
  await page.getByRole("button", { name: /Preview/ }).click();
  await expect(page.getByText("Location pending")).toBeVisible();
  await page.getByRole("button", { name: "Confirm and send" }).click();
  await expect(page.getByText("REPORTS STILL PENDING")).toBeVisible();
  const assignment = page.url();

  // Jaeffer answers inside EXM
  await page.getByRole("link", { name: "Continue my report" }).click();
  const own = { "What is the name": "DHL HQ", "Where is the IRO": "Gerji", "What kind": "DHL Headquarters" };
  await expect(page.getByRole("button", { name: "Submit my report" })).toBeDisabled();
  const done = new Set<string>();
  for (let i = 0; i < 25; i++) {
    const groups = page.locator("ol > li");
    const ids = await groups.evaluateAll((els) => els.map((e) => e.id));
    const next = ids.find((x) => !done.has(x));
    if (!next) break;
    done.add(next);
    const g = page.locator(`#${next}`);
    const a = answerFor((await g.locator("legend").textContent())!, own);
    if (a === "I don't know") await g.getByRole("checkbox").check();
    else if (await g.getByText(a, { exact: true }).count()) await g.getByText(a, { exact: true }).click();
    else { await g.getByRole("textbox").fill(a); await g.getByRole("textbox").blur(); }
    await expect(g.getByText("Saved", { exact: true })).toBeVisible();
  }
  await page.reload(); // everything typed is still there
  await expect(page.locator("#iro_name textarea")).toHaveValue("DHL HQ");
  await shot(page, "my-report");
  await page.getByRole("button", { name: "Submit my report" }).click();
  await page.getByRole("button", { name: "No, I’m finished" }).click();
  await expect(page.getByText("Your report is submitted")).toBeVisible();

  // The dashboard stays open in one tab while the phones answer in another
  await phone(page, "Temesgen", "WhatsApp", { "What is the name": "Cherkos IRO", "Where is the IRO": "Cherkos, near the church", "What kind": "IRO" });
  await page.goto("/");
  await expect(page.getByText("2 of 3 received. Waiting for Meron.")).toBeVisible();
  await expect(page.getByText("ALL TEAM REPORTS RECEIVED")).toHaveCount(0);
  await page.getByRole("button", { name: "Send reminder" }).click();
  await expect(page.getByText("Reminder is on its way.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-live", "on");
  await shot(page, "dashboard-pending");

  const phoneTab = await context.newPage();
  await phoneTab.goto("/simulator");
  await phoneTab.getByRole("link", { name: "Meron Telegram" }).click();
  await expect(phoneTab.getByText(/Reminder for Meron/)).toBeVisible();
  await phone(phoneTab, "Meron", "Telegram", { "What is the name": "Ayat IRO", "Where is the IRO": "Ayat", "What kind": "IRO" });
  await phoneTab.close();

  // No reload here: Realtime must bring the news
  await expect(page.getByText("ALL TEAM REPORTS RECEIVED")).toBeVisible();
  await expect(page.getByText(/Your reports are ready for review/)).toBeVisible();
  await shot(page, "dashboard-complete");
  await page.getByRole("link", { name: "Review, approve and send" }).click();
  await expect(page).toHaveURL(`${assignment}/review`);

  for (const name of ["Jaeffer", "Temesgen", "Meron"]) {
    await page.goto(`${assignment}/review`);
    await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
    await expect(page.getByRole("button", { name: "Approve report" })).toBeDisabled();
    await expect(page.getByText("Not provided").first()).toBeVisible();
    if (name === "Temesgen") await shot(page, "review");
    await page.getByRole("button", { name: "Yes, confirm" }).click();
    await expect(page.getByRole("button", { name: "Approve report" })).toBeEnabled();
    if (name === "Meron") {
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await page.getByLabel("Problems found").fill("The internet connection is slow in the afternoon.");
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByText("History (2 versions)")).toBeVisible();
    }
    await page.getByRole("button", { name: "Approve report" }).click();
    await expect(page.getByRole("link", { name: "Send to manager" })).toBeVisible();
  }

  await page.goto(`${assignment}/review`);
  await page.getByRole("button", { name: "Select approved (3)" }).click();
  await page.getByRole("button", { name: "Send to manager (3)" }).click();
  await expect(page.getByText("3 separate PDFs, one email each")).toBeVisible();

  // A private link works for the manager without a login, and stops when it is turned off
  await page.getByRole("button", { name: "Create link" }).click();
  const link = (await page.getByTestId("share-link").textContent())!;
  await expect(page.getByText(/3 reports. Not opened yet/)).toBeVisible();
  await shot(page, "send");
  const stranger = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
  const boss = await stranger.newPage();
  await boss.goto(link);
  for (const t of ["Ayat IRO", "Cherkos IRO", "DHL HQ"]) await expect(boss.getByRole("heading", { name: t })).toBeVisible();
  await expect(boss.getByText("The internet connection is slow in the afternoon.")).toBeVisible();
  await expect(boss.getByText("4 out of 5", { exact: true })).toHaveCount(3);
  expect(await boss.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await expect(boss.locator("body")).not.toContainText(/Meron|Temesgen|Jaeffer/); // one team, no names
  const full = await stranger.request.get(new URL(`${new URL(link).pathname}/pdf/all`, link).href);
  expect((await full.body()).subarray(0, 5).toString()).toBe("%PDF-");
  if (SHOTS) fs.writeFileSync(`${SHOTS}/team.pdf`, await full.body());
  await shot(boss, "manager-phone");
  const pdfUrl = new URL((await boss.getByRole("link", { name: "Open PDF" }).first().getAttribute("href"))!, link).href;
  const pdf = await stranger.request.get(pdfUrl);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  if (SHOTS) fs.writeFileSync(`${SHOTS}/report.pdf`, await pdf.body());
  // An old stored file must not come back: the approved text is always shown in the current design
  await sql`update reports set pdf_path = 'missing/old.pdf'`;
  await sql`update report_share_items set pdf_path = 'missing/old.pdf'`;
  expect((await stranger.request.get(pdfUrl)).status()).toBe(200);
  expect((await page.request.get(`/api/reports/${pdfUrl.split("/").pop()}/pdf`)).headers()["content-type"]).toBe("application/pdf");
  await boss.goto("/reports");
  await expect(boss).toHaveURL(/login/); // the link opens nothing else
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("The link is turned off.")).toBeVisible();
  await boss.goto(link);
  await expect(boss.getByText("This link does not work any more")).toBeVisible();
  expect((await stranger.request.get(pdfUrl)).status()).toBe(404);
  await stranger.close();
  await page.getByRole("button", { name: "Send 3 reports to Sara Manager" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole("list").getByText("Sent", { exact: true })).toHaveCount(3);
  await shot(page, "reports");

  // The manager really received three emails, each with one PDF
  const box = (await (await fetch("http://127.0.0.1:54324/api/v1/messages")).json()) as { messages: { ID: string; Attachments: number; To: { Address: string }[] }[] };
  expect(box.messages).toHaveLength(3);
  for (const m of box.messages) { expect(m.Attachments).toBe(1); expect(m.To[0]!.Address).toBe("manager@example.com"); }
  const files = await Promise.all(box.messages.map(async (m) => ((await (await fetch(`http://127.0.0.1:54324/api/v1/message/${m.ID}`)).json()) as { Attachments: { FileName: string }[] }).Attachments[0]!.FileName));
  expect(files.map((f) => f.slice(11)).sort()).toEqual(["Ayat-IRO.pdf", "Cherkos-IRO.pdf", "DHL-HQ.pdf"]);

  // Find an old report again
  await page.getByLabel("Search reports").fill("cherkos");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("link", { name: /Temesgen/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Meron/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Day overview" }).click();
  await expect(page.getByText("4.0 of 5")).toBeVisible();
  await expect(page.getByText("4,500", { exact: true })).toBeVisible(); // 3 x 1,500 birr
  await shot(page, "day");
  for (const p of ["/notifications", "/iros", "/assignments", "/settings/questions"]) { await page.goto(p); await expect(page.locator("h1")).toBeVisible(); await shot(page, p.slice(1).replace("/", "-")); }

  // Everything together, from approved reports only
  await page.goto("/overview");
  await expect(page.getByText("4,500 birr")).toBeVisible();
  await expect(page.getByText("3 of 3 IROs")).toBeVisible();
  await page.getByRole("button", { name: /: 9 transactions$/ }).hover();
  await expect(page.locator("figcaption").getByText("9 transactions")).toBeVisible();
  await expect(page.getByRole("row", { name: /Ayat IRO/ })).toContainText("1,500");
  const overall = await page.request.get("/api/overview/pdf?period=30");
  expect((await overall.body()).subarray(0, 5).toString()).toBe("%PDF-");
  expect((await request.newContext().then((c) => c.get(new URL("/api/overview/pdf", page.url()).href, { maxRedirects: 0 }))).status()).toBeGreaterThanOrEqual(300);

  // Phone size: nothing may scroll sideways
  await page.setViewportSize({ width: 390, height: 844 });
  for (const p of ["/", "/members", "/reports", "/notifications", "/settings", assignment, "/assignments/new", "/simulator", "/iros", "/overview"]) {
    await page.goto(p);
    await expect(page.locator("h1")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0);
  }
  await page.goto("/"); await shot(page, "phone-dashboard");
  await page.goto("/reports"); await shot(page, "phone-reports");
  expect(errors).toEqual([]);
});

test("webhooks and downloads refuse strangers", async ({ request }) => {
  expect((await request.post("/api/webhooks/telegram", { data: {} })).status()).toBe(403);
  expect((await request.post("/api/webhooks/whatsapp", { data: {} })).status()).toBe(403);
  expect((await request.get("/api/worker")).status()).toBe(403);
  const pdf = await request.get(`/api/reports/00000000-0000-4000-8000-000000000000/pdf`, { maxRedirects: 0 });
  expect([307, 403]).toContain(pdf.status());
});
