import crypto from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { answerAll, assign, complete, completeInternal, count, lastOut, NEW_IRO, reset, runJobs, send, sql, tap, type World } from "./helpers";
import { approveReport, queueDelivery } from "@/lib/deliver";
import { excuse, markFinished, remind, remindAll } from "@/lib/assignments";
import { applyStatus, messageFailed } from "@/lib/messages";
import { addVersion, getReport } from "@/lib/report";
import { loadPdf } from "@/lib/supabase-admin";

let w: World;
beforeEach(async () => { w = await reset(); });
afterAll(() => sql.end());

const statuses = async (a: string) => Object.fromEntries((await sql`select t.full_name, am.status from assignment_members am join team_members t on t.id = am.member_id where assignment_id = ${a}`).map((r) => [r.full_name, r.status]));
const manager = { name: "Manager", email: "manager@example.com" };
const confirmAll = () => sql`update submissions set match_status = 'confirmed'`;

describe("Test A: full day", () => {
  it("collects three reports, notifies once, approves and sends three PDFs", async () => {
    const a = await assign(w, [w.jaeffer, w.temesgen.id, w.meron.id]);
    await runJobs();
    expect(await statuses(a)).toEqual({ Jaeffer: "not_sent", Temesgen: "sent", Meron: "sent" });
    expect(await count("messages", "direction = 'out'")).toBe(2); // nothing is sent to Jaeffer

    await completeInternal(w.jaeffer, NEW_IRO("DHL HQ", "Gerji", { branch_type: "DHL Headquarters" }));
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos"));
    expect(await count("notifications", "kind = 'all_complete'")).toBe(0);
    await complete(w.meron, NEW_IRO("Ayat IRO", "Ayat"));
    await runJobs();

    expect(await statuses(a)).toEqual({ Jaeffer: "submitted", Temesgen: "submitted", Meron: "submitted" });
    expect(await count("iros")).toBe(3);
    expect(await count("field_visits")).toBe(3);
    expect(await count("submissions", "submitted_at is not null")).toBe(3);
    expect(await count("notifications", "kind = 'all_complete'")).toBe(1);
    const reports = await sql<{ id: string }[]>`select id from reports where status = 'ready'`;
    expect(reports).toHaveLength(3);

    await expect(approveReport(reports[0]!.id, w.admin, 1)).rejects.toThrow(/confirm which IRO/);
    await confirmAll();
    for (const r of reports) {
      await approveReport(r.id, w.admin, 1);
      await sql.begin((tx) => queueDelivery(tx, r.id, w.admin, manager, false));
    }
    await runJobs();
    expect(await count("reports", "status = 'sent'")).toBe(3);
    expect(await count("report_deliveries", "status = 'sent' and simulated")).toBe(3);
    const pdf = await loadPdf((await getReport(sql, reports[0]!.id))!.pdf_path!);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    await expect(sql.begin((tx) => queueDelivery(tx, reports[0]!.id, w.admin, manager, false))).rejects.toThrow(/already sent/);
  });
});

describe("Test B: two of three submit", () => {
  it("keeps the third pending and reminds only that person", async () => {
    const a = await assign(w, [w.jaeffer, w.temesgen.id, w.meron.id]);
    await runJobs();
    await completeInternal(w.jaeffer, NEW_IRO("DHL HQ", "Gerji"));
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos"));
    await runJobs();
    expect((await statuses(a)).Meron).toBe("sent");
    expect((await sql`select completed_at from assignments`)[0]!.completed_at).toBeNull();
    expect(await count("notifications", "kind = 'all_complete'")).toBe(0);
    expect((await sql`select body from notifications where kind = 'pending_members'`)[0]!.body).toBe("Meron");
    expect(await count("reports")).toBe(0);
    const before = await count("messages", `member_id = '${w.temesgen.id}'`);
    expect(await remindAll(a, w.admin)).toBe(1);
    expect((await lastOut(w.meron)).body).toMatch(/Reminder for Meron/);
    expect(await count("messages", `member_id = '${w.temesgen.id}'`)).toBe(before);
  });
});

describe("Test C: other cases", () => {
  it("links two spellings of one place to one IRO and one field visit, with two reports", async () => {
    await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos", { service_points: "3" }));
    await complete(w.meron, NEW_IRO("dhl cherkos", "cherkos near church", { service_points: "5" }));
    await runJobs();
    expect(await count("iros")).toBe(1);
    expect(await count("field_visits")).toBe(1);
    expect(await count("reports", "status = 'ready'")).toBe(2);
    expect((await sql`select body from notifications where kind = 'contradiction'`)[0]!.body).toBe("Different number of service points: Meron said 5, Temesgen said 3.");
  });

  it("flags an ambiguous name and creates no duplicate", async () => {
    await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos"));
    await complete(w.meron, NEW_IRO("Kirkos", "Kirkos"));
    expect(await count("iros")).toBe(1);
    expect(await count("submissions", "match_status = 'needs_confirmation' and iro_id is null")).toBe(1);
  });

  it("creates one IRO when two people report the same new place at the same moment", async () => {
    await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await answerAll(w.temesgen, NEW_IRO("Bole IRO", "Bole"));
    await answerAll(w.meron, NEW_IRO("Bole IRO", "Bole"));
    await Promise.all([tap(w.temesgen, "Submit"), tap(w.meron, "Submit")]);
    expect(await count("iros")).toBe(1);
    // ...and one completion when the last two finish in the same moment
    await Promise.all([tap(w.temesgen, "No"), tap(w.meron, "No")]);
    await Promise.all([runJobs(), runJobs()]);
    expect(await count("notifications", "kind = 'all_complete'")).toBe(1);
    expect(await count("jobs", "kind = 'generate_report'")).toBe(2);
    expect(await count("report_versions")).toBe(2);
  });

  it("never deadlocks when the last two finish together (repeated)", async () => {
    for (let i = 0; i < 12; i++) {
      const a = await assign(w, [w.temesgen.id, w.meron.id]);
      await runJobs();
      await answerAll(w.temesgen, NEW_IRO("Bole IRO", "Bole"));
      await answerAll(w.meron, NEW_IRO("Bole IRO", "Bole"));
      await Promise.all([tap(w.temesgen, "Submit"), tap(w.meron, "Submit")]);
      await Promise.all([tap(w.temesgen, "No"), tap(w.meron, "No")]);
      expect(await count("notifications", `dedupe_key = 'complete:${a}'`)).toBe(1);
    }
  });

  it("makes two reports for one person who visited two locations", async () => {
    const a = await assign(w, [w.meron.id]);
    await runJobs();
    await answerAll(w.meron, NEW_IRO("Ayat IRO", "Ayat"));
    await tap(w.meron, "Submit");
    await tap(w.meron, "Yes");
    expect((await statuses(a)).Meron).toBe("in_progress");
    await answerAll(w.meron, NEW_IRO("Bole IRO", "Bole"));
    await tap(w.meron, "Submit");
    await tap(w.meron, "No");
    await runJobs();
    expect(await count("reports", "status = 'ready'")).toBe(2);
  });

  it("shares one questionnaire across both channels", async () => {
    await sql`update team_members set telegram_chat_id = '7002' where id = ${w.temesgen.id}`;
    await assign(w, [w.temesgen.id], { both: true });
    await runJobs();
    const tg = { ...w.temesgen, channel: "telegram" as const, from: "7002" };
    await tap(w.temesgen, "Start");
    await send(w.temesgen, { text: "Cherkos IRO" });
    await tap(tg, "Start"); // continues in the other app, at the second question
    expect((await lastOut(tg)).body).toMatch(/Where is it located/);
    await send(tg, { text: "Cherkos" });
    await complete(tg, NEW_IRO("x", "x"));
    expect(await count("submissions")).toBe(1);
  });

  it("ignores a repeated webhook and an old button", async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    await tap(w.meron, "Start");
    await send(w.meron, { text: "Ayat IRO" }, "sim-same");
    await send(w.meron, { text: "Ayat IRO" }, "sim-same");
    expect((await sql`select current_key from assignment_members`)[0]!.current_key).toBe("iro_location");
    await send(w.meron, { text: "Ayat" });
    const { buttons } = await lastOut(w.meron);
    await tap(w.meron, "IRO");
    await send(w.meron, { action: buttons[1]!.id, text: "DHL branch" });
    expect((await sql`select value from answers where question_key = 'branch_type'`)[0]!.value).toBe("iro");
    expect((await lastOut(w.meron)).body).toMatch(/earlier question/);
  });

  it("never lets a person reach someone else's questionnaire", async () => {
    await assign(w, [w.temesgen.id]);
    await runJobs();
    const { buttons } = await lastOut(w.temesgen);
    await send(w.meron, { action: buttons[0]!.id });
    expect((await lastOut(w.meron)).body).toMatch(/no open questionnaire/);
    expect(await count("submissions")).toBe(0);
  });

  it("does not create or send twice when the button is pressed twice", async () => {
    const clientKey = crypto.randomUUID();
    const [x, y] = await Promise.all([assign(w, [w.meron.id], { clientKey }), assign(w, [w.meron.id], { clientKey })]);
    expect(x).toBe(y);
    expect(await count("messages")).toBe(1);
  });

  it("shows a failed message as failed and notifies", async () => {
    const a = await assign(w, [w.temesgen.id]);
    await runJobs();
    const [m] = await sql`select provider_message_id from messages`;
    await applyStatus("whatsapp", { providerId: m!.provider_message_id, status: "failed", error: "Number is not on WhatsApp" });
    expect((await statuses(a)).Temesgen).toBe("failed");
    expect((await sql`select body from notifications where kind = 'failed_whatsapp'`)[0]!.body).toBe("Number is not on WhatsApp");
  });

  it("does not go backwards when delivery updates arrive out of order", async () => {
    await assign(w, [w.temesgen.id]);
    await runJobs();
    const providerId = (await sql`select provider_message_id from messages`)[0]!.provider_message_id;
    await applyStatus("whatsapp", { providerId, status: "read" });
    await applyStatus("whatsapp", { providerId, status: "delivered" });
    expect((await sql`select status from messages`)[0]!.status).toBe("read");
  });

  it("refuses to send unapproved reports and removes approval after an edit", async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    await complete(w.meron, NEW_IRO("Ayat IRO", "Ayat"));
    await runJobs();
    await confirmAll();
    const id = (await sql`select id from reports`)[0]!.id as string;
    await expect(sql.begin((tx) => queueDelivery(tx, id, w.admin, manager, false))).rejects.toThrow(/Only approved/);
    await approveReport(id, w.admin, 1);
    await sql.begin((tx) => queueDelivery(tx, id, w.admin, manager, false));
    const r = (await getReport(sql, id))!;
    await sql.begin((tx) => addVersion(tx, id, r.content!, "edit", w.admin)); // edited before the email left
    await runJobs();
    expect((await getReport(sql, id))!.status).toBe("ready");
    expect(await count("report_deliveries", "status = 'failed'")).toBe(1);
    await expect(approveReport(id, w.admin, 1)).rejects.toThrow(/changed since/);
    await expect(sql`update reports set status = 'approved' where id = ${id}`).rejects.toThrow(/check constraint/);
  });

  it("writes Not provided, flags missing answers and keeps originals frozen", async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    const { owner_feedback: _, problems: __, ...rest } = NEW_IRO("Ayat IRO", "Ayat");
    await complete(w.meron, rest);
    await runJobs();
    const [v] = await sql`select content from report_versions`;
    expect(v!.content.sections.owner_feedback).toBe("Not provided");
    expect(v!.content.sections.transactions).toBe("Number of transactions: 3\nTotal amount: 1,500 birr");
    expect((await sql`select question_key from submission_flags where kind = 'missing'`).map((r) => r.question_key)).toEqual(["problems"]);
    await expect(sql`update answers set raw = 'x'`).rejects.toThrow(/cannot be changed/);
    await expect(sql`delete from answers`).rejects.toThrow(/cannot be changed/);
  });

  it("does not claim everyone submitted when someone was excused", async () => {
    const a = await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos"));
    const am = (await sql`select id from assignment_members where member_id = ${w.meron.id}`)[0]!.id;
    await excuse(am, "Sick", w.admin);
    expect((await sql`select title from notifications where kind = 'all_complete'`)[0]!.title).toBe("1 of 2 reports received, 1 excused");
    expect((await statuses(a)).Meron).toBe("excused");
    await expect(remind(am, w.admin)).rejects.toThrow(/already finished/);
    await tap(w.meron, "Start");
    expect((await lastOut(w.meron)).body).toMatch(/no open questionnaire/);
  });

  it("lets the admin finish for someone who never answered the last question", async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    await answerAll(w.meron, NEW_IRO("Ayat IRO", "Ayat"));
    await tap(w.meron, "Submit");
    await markFinished((await sql`select id from assignment_members`)[0]!.id, w.admin);
    expect(await count("notifications", "kind = 'all_complete'")).toBe(1);
  });

  it("changes one answer from the summary and asks questions that now apply", async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    await answerAll(w.meron, NEW_IRO("Ayat IRO", "Ayat", { transactions_made: "no" }));
    await send(w.meron, { text: "11" });
    await tap(w.meron, "Yes");
    expect((await lastOut(w.meron)).body).toMatch(/How many transactions/);
    await send(w.meron, { text: "many" });
    expect((await lastOut(w.meron)).body).toMatch(/one number/);
    await send(w.meron, { text: "7" });
    await tap(w.meron, "Back");
    await send(w.meron, { text: "8" });
    await send(w.meron, { text: "900" });
    expect((await lastOut(w.meron)).body).toMatch(/Is everything correct/);
    expect((await sql`select value from answers where question_key = 'transactions_count'`)[0]!.value).toBe(8);
  });

  it("follow-up: confirms the chosen IRO and shows open problems", async () => {
    await assign(w, [w.temesgen.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos"));
    const iro = (await sql`update iros set is_confirmed = true returning id`)[0]!.id as string;
    await assign(w, [w.meron.id], { visitType: "follow_up", presetIroId: iro });
    await runJobs();
    await tap(w.meron, "Start");
    expect((await lastOut(w.meron)).body).toBe("Were you at Cherkos IRO, Cherkos?");
    await tap(w.meron, "Yes");
    expect((await lastOut(w.meron)).body).toBe("Who did you meet?");
    for (const t of ["Sara", "2", "4", "Retrained two clerks", "2"]) await send(w.meron, { text: t });
    expect((await lastOut(w.meron)).body).toMatch(/earlier problems solved\?\nLast reported: “Internet is slow”/);
    await complete(w.meron, { problems: "none", follow_up_needed: "no" });
    expect(await count("submissions", `iro_id = '${iro}'`)).toBe(2);
    expect(await count("iros")).toBe(1);
  });

  it("refuses WhatsApp when it is turned off", async () => {
    process.env.WHATSAPP_ENABLED = "";
    try { await expect(assign(w, [w.temesgen.id])).rejects.toThrow(/WhatsApp is turned off/); }
    finally { process.env.WHATSAPP_ENABLED = "true"; }
    expect(await count("messages")).toBe(0);
  });

  it("keeps a permanent failure out of the way of the other channel", async () => {
    await sql`update team_members set telegram_chat_id = '7002' where id = ${w.temesgen.id}`;
    const a = await assign(w, [w.temesgen.id], { both: true });
    await runJobs();
    await messageFailed((await sql`select id from messages where channel = 'whatsapp'`)[0]!.id, "blocked");
    expect((await statuses(a)).Temesgen).toBe("sent");
    expect(await count("notifications", "kind = 'failed_whatsapp'")).toBe(1);
  });
});

describe("security", () => {
  it("row level security hides everything from anyone who is not the administrator", async () => {
    await assign(w, [w.meron.id]);
    const asUser = (uid: string) => sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: uid, role: "authenticated" })}, true)`;
      await tx.unsafe("set local role authenticated");
      return (await tx`select count(*)::int as n from team_members`)[0]!.n;
    });
    expect(await asUser(w.admin)).toBe(3);
    expect(await asUser(crypto.randomUUID())).toBe(0);
    await expect(sql.begin(async (tx) => { await tx.unsafe("set local role anon"); await tx`select * from team_members`; })).rejects.toThrow(/permission denied/);
    const open = await sql`select tablename from pg_tables where schemaname = 'public' and not rowsecurity`;
    expect(open).toHaveLength(0);
  });
});
