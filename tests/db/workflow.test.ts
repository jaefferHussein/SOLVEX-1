import crypto from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { answerAll, assign, complete, completeInternal, count, lastOut, NEW_IRO, OLD_NEW_IRO, reset, runJobs, send, sql, tap, useVersion, type World } from "./helpers";
import { approveReport, queueDelivery, queueToChat } from "@/lib/deliver";
import { cancelVisit, excuse, markFinished, remind, remindAll } from "@/lib/assignments";
import { applyStatus, messageFailed } from "@/lib/messages";
import { addVersion, getReport } from "@/lib/report";
import { activeShares, createShare, markShared, openShare, revokeShare } from "@/lib/share";
import { connectManager, createManagerInvite, disconnectManager, getManagerChat } from "@/lib/manager";
import { requestReport } from "@/lib/completion";
import { deleteReports } from "@/lib/remove";
import { needsUpdate, retriesOn, runUpdate, turnOnRetries } from "@/lib/setup";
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

    await completeInternal(w.jaeffer, NEW_IRO("DHL HQ", "Gerji"));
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
    await useVersion(3);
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
    expect((await lastOut(tg)).body).toMatch(/Who is the owner/);
    await send(tg, { text: "Ato Bekele" });
    await complete(tg, NEW_IRO("x", "x"));
    expect(await count("submissions")).toBe(1);
  });

  it("ignores a repeated webhook and an old button", async () => {
    await useVersion(1);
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

  it("old questions: writes Not provided, flags missing answers and keeps originals frozen", async () => {
    await useVersion(1);
    await assign(w, [w.meron.id]);
    await runJobs();
    const { owner_feedback: _, problems: __, ...rest } = OLD_NEW_IRO("Ayat IRO", "Ayat");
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
    await useVersion(1);
    await assign(w, [w.meron.id]);
    await runJobs();
    await answerAll(w.meron, OLD_NEW_IRO("Ayat IRO", "Ayat", { transactions_made: "no" }));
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

  it("follow-up: confirms the chosen IRO, accepts typed text and writes the report", async () => {
    await assign(w, [w.temesgen.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos"));
    const iro = (await sql`update iros set is_confirmed = true returning id`)[0]!.id as string;
    await assign(w, [w.meron.id], { visitType: "follow_up", presetIroId: iro });
    await runJobs();
    await tap(w.meron, "Start");
    expect((await lastOut(w.meron)).body).toBe("Did you visit Cherkos IRO, Cherkos?");
    await tap(w.meron, "Yes");
    expect((await lastOut(w.meron)).body).toBe("Who is the owner of the IRO?"); // name and location are known
    await send(w.meron, { text: "Sara" });
    expect((await lastOut(w.meron)).buttons.map((b) => b.label)).toEqual(["Refresher training", "Technical support", "Refresher training and technical support", "No support provided", "I don't know", "Back"]);
    await send(w.meron, { text: "Retrained two clerks" }); // typed text instead of a button
    await complete(w.meron, { understanding: "Fairly well", has_problems: "yes", problems: "Refunds", afropay_usage: "With some difficulty", follow_up_needed: "yes", follow_up_detail: "Check refunds", rating: "3" });
    await runJobs();
    const [v] = await sql`select v.content from report_versions v join reports r on r.id = v.report_id join submissions s on s.id = r.submission_id join assignment_members am on am.id = s.assignment_member_id where am.member_id = ${w.meron.id}`;
    expect(v!.content.sections).toMatchObject({
      outlet: "Owner: Sara", activities: "Retrained two clerks.", training: "The clerks understand the system fairly well.", transactions: "How effectively they use Afropay: With some difficulty", owner_feedback: "",
      problems: "Refunds.", follow_up: "A follow-up visit is required. Reason: Check refunds.", rating: "3 out of 5",
    });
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

describe("new IRO questions", () => {
  it("asks them in the chosen order, with buttons, and writes them in the report", async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    await tap(w.meron, "Start");
    const seen: string[] = [];
    const a = NEW_IRO("Ayat IRO", "Ayat", { problems: "None" });
    for (let i = 0; i < 20; i++) {
      const [s] = await sql`select step, current_key from assignment_members`;
      if (s!.step !== "question") break;
      seen.push(s!.current_key);
      const { buttons } = await lastOut(w.meron);
      const b = buttons.find((x) => x.label.toLowerCase() === a[s!.current_key]!.toLowerCase());
      await send(w.meron, b ? { action: b.id, text: b.label } : { text: a[s!.current_key] });
    }
    expect(seen).toEqual(["iro_name", "owner_name", "iro_location", "points_and_clerks", "activities", "training_result", "afropay_in_use", "transactions_count", "transactions_total", "peak_hours", "problems", "support_rating", "follow_up_needed", "rating"]);
    await tap(w.meron, "Submit");
    await tap(w.meron, "No");
    await runJobs();
    const [v] = await sql`select content from report_versions`;
    expect(v!.content.sections).toMatchObject({
      outlet: "Owner: Ato Bekele\nService points: 2\nClerks: 4", activities: "We set up the system and trained the clerks.", training: "They can use it alone.",
      transactions: "Processing transactions with Afropay: Yes\nTransactions completed: 12\nTotal value: 8,500 birr\nPeak hours: Morning", owner_feedback: "The owner and the clerks were very cooperative.", problems: "We encountered no problems or challenges.", follow_up: "No follow-up visit is required.", rating: "4 out of 5",
    });
  });
  it("asks again when somebody answers in Amharic", async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    await tap(w.meron, "Start");
    await send(w.meron, { text: "አያት" });
    expect((await lastOut(w.meron)).body).toMatch(/^Please answer in English\.\n\nWhat is the name of the IRO/);
    expect(await count("answers")).toBe(0);
    await send(w.meron, { text: "Ayat IRO" });
    expect((await lastOut(w.meron)).body).toMatch(/Who is the owner/);
  });
  it("skips the training question when only the system was set up", async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    await complete(w.meron, NEW_IRO("Ayat IRO", "Ayat", { activities: "system setup only", peak_hours: "Morning and evening" }));
    await runJobs();
    expect(await count("answers", "question_key = 'training_result'")).toBe(0);
    const [v] = await sql`select content from report_versions`;
    expect(v!.content.sections.training).toBe("There was no training on this visit.");
    expect(v!.content.sections.transactions).toMatch(/Peak hours: Morning and evening/);
  });
});

describe("transactions", () => {
  it("are asked only when Afropay is in use, and appear in the summary", async () => {
    await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Ayat IRO", "Ayat"));
    await complete(w.meron, NEW_IRO("Bole IRO", "Bole", { afropay_in_use: "no" }));
    await runJobs();
    expect(await count("answers", "question_key in ('transactions_count', 'transactions_total')")).toBe(2);
    const s = (await sql`select content->'sections' as s from report_versions order by content->>'iroName'`).map((r) => r.s);
    expect(s[0].summary).toContain("Transactions completed: 12, with a total value of 8,500 birr.");
    expect(s[1].transactions).toBe("Processing transactions with Afropay: No\nPeak hours: Morning");
  });
});

describe("version 2 questions", () => {
  it("still give a full report", async () => {
    await useVersion(2);
    await assign(w, [w.meron.id]);
    await runJobs();
    await complete(w.meron, NEW_IRO("Ayat IRO", "Ayat", { activities: "Orchestrated the system only", support_rating: "Good" }));
    await runJobs();
    const [v] = await sql`select content from report_versions`;
    expect(v!.content.sections).toMatchObject({ activities: "We set up the system. We did not train the clerks on this visit.", training: "There was no training on this visit.", owner_feedback: "We rated the support from the clerks and the owner “Good”.", rating: "4 out of 5" });
  });
});

describe("service points and clerks in one question", () => {
  it("fills both numbers, and keeps an unclear answer as typed", async () => {
    await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Ayat IRO", "Ayat", { points_and_clerks: "3 and 5" }));
    await complete(w.meron, NEW_IRO("Bole IRO", "Bole", { points_and_clerks: "3" }));
    await runJobs();
    expect((await sql`select service_points, clerks from iros order by name`).map((i) => [i.service_points, i.clerks])).toEqual([[3, 5], [null, null]]);
    const outlets = (await sql`select content->'sections'->>'outlet' as o from report_versions order by content->>'iroName'`).map((r) => r.o);
    expect(outlets).toEqual(["Owner: Ato Bekele\nService points: 3\nClerks: 5", "Owner: Ato Bekele\nService points and clerks: 3"]);
  });
});

describe("links for the manager", () => {
  const ready = async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    await complete(w.meron, NEW_IRO("Ayat IRO", "Ayat"));
    await runJobs();
    await confirmAll();
    return (await sql`select id from reports`)[0]!.id as string;
  };
  const tokenOf = (path: string) => path.split("/").pop()!;
  it("shares only approved reports and hides them again after a change", async () => {
    const id = await ready();
    await expect(createShare([id], w.admin)).rejects.toThrow(/Only approved/);
    await expect(markShared([id], w.admin)).rejects.toThrow(/Only approved/);
    await approveReport(id, w.admin, 1);
    const token = tokenOf(await createShare([id], w.admin));
    expect((await openShare(token))![0]).toMatchObject({ id, current: true, content: { iroName: "Ayat IRO" } });
    expect(await count("report_shares", `token_hash = '${token}'`)).toBe(0); // the token itself is never stored
    expect(await count("report_deliveries")).toBe(0); // a link sends nothing
    expect((await getReport(sql, id))!.status).toBe("approved"); // ...and only the admin says that it was sent
    await markShared([id], w.admin);
    expect((await getReport(sql, id))!.status).toBe("sent");
    const r = (await getReport(sql, id))!;
    await sql.begin((tx) => addVersion(tx, id, r.content!, "edit", w.admin));
    expect((await openShare(token))![0]!.current).toBe(false);
  });
  it("stops working when it is turned off, expired or wrong", async () => {
    const id = await ready();
    await approveReport(id, w.admin, 1);
    const a = tokenOf(await createShare([id], w.admin)), b = tokenOf(await createShare([id], w.admin));
    const [share] = (await activeShares([id])).slice(-1);
    await revokeShare(share!.id, w.admin);
    expect(await openShare(a)).toBeNull();
    expect(await openShare(b)).not.toBeNull();
    await sql`update report_shares set expires_at = now() - interval '1 second'`;
    expect(await openShare(b)).toBeNull();
    expect(await openShare("x".repeat(43))).toBeNull();
    expect(await openShare("' or 1=1")).toBeNull();
  });
});

describe("the manager in Telegram", () => {
  const boss = { id: "", from: "9009", channel: "telegram" as const };
  const start = async (url: string, from = boss.from) => send({ ...boss, from }, { text: `/start ${new URL(url, "http://x").searchParams.get("start")}` });
  it("connects once with the newest link only", async () => {
    const old = await createManagerInvite(), fresh = await createManagerInvite();
    await start(old);
    expect(await getManagerChat()).toBeNull();
    await start(fresh);
    expect(await getManagerChat()).toMatchObject({ chatId: "9009" });
    await start(fresh, "666"); // a used link does not hand the reports to somebody else
    expect((await getManagerChat())!.chatId).toBe("9009");
    await sql`insert into settings (key, value) values ('manager_invite', ${sql.json({ hash: "x", expires: 1 })})`;
    expect(await sql.begin((tx) => connectManager(tx, "x", { chatId: "1" }))).toBe(false);
    await disconnectManager();
    expect(await getManagerChat()).toBeNull();
  });
  it("sends approved reports as one PDF, only when asked, and never an edited one", async () => {
    await start(await createManagerInvite());
    await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos"));
    await complete(w.meron, NEW_IRO("Ayat IRO", "Ayat"));
    await runJobs();
    await confirmAll();
    const ids = (await sql`select id from reports`).map((r) => r.id as string);
    const chat = (await getManagerChat())!;
    const toBoss = (list: string[], again = false) => sql.begin((tx) => queueToChat(tx, list, w.admin, chat, again));
    await expect(toBoss(ids)).rejects.toThrow(/Only approved/);
    for (const r of ids) await approveReport(r, w.admin, 1);
    await runJobs();
    expect(await count("report_deliveries")).toBe(0); // approving sends nothing
    const calls: { method: string; form: FormData }[] = [];
    for (const k of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_BOT_USERNAME", "TELEGRAM_WEBHOOK_SECRET"]) vi.stubEnv(k, "t");
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      if (!String(url).includes("api.telegram.org")) return real(url as string, init);
      calls.push({ method: String(url).split("/").pop()!, form: init!.body as FormData });
      return Response.json({ ok: true, result: { message_id: 1 } });
    });
    try {
      await toBoss(ids);
      await runJobs();
      expect(calls.map((c) => c.method)).toEqual(["sendDocument"]); // one file for the whole team
      expect(calls[0]!.form.get("chat_id")).toBe("9009");
      expect(calls[0]!.form.get("caption")).toMatch(/^Team rollout report, 2 visits\nAyat IRO .*\nCherkos IRO/);
      const file = calls[0]!.form.get("document") as File;
      expect(file.name).toMatch(/_Team-report\.pdf$/);
      expect((await file.text()).slice(0, 5)).toBe("%PDF-");
      expect(await count("notifications", "read_at is null and (href like '/submissions/%' or href like '/reports/%' or href like '/assignments/%')")).toBe(0); // no reminders after sending
      expect(await count("reports", "status = 'sent'")).toBe(2);
      expect(await count("report_deliveries", "status = 'sent' and channel = 'telegram' and not simulated")).toBe(2);
      await expect(toBoss(ids)).rejects.toThrow(/already sent/);
      await toBoss([ids[0]!], true);
      const r = (await getReport(sql, ids[0]!))!;
      await sql.begin((tx) => addVersion(tx, ids[0]!, r.content!, "edit", w.admin));
      await runJobs();
      expect(calls).toHaveLength(1);
      expect((await getReport(sql, ids[0]!))!.status).toBe("ready");
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });
});

describe("deleting reports", () => {
  it("removes the report, answers, PDF and links, and leaves the rest alone", async () => {
    const a = await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos"));
    await complete(w.meron, NEW_IRO("Ayat IRO", "Ayat"));
    await runJobs();
    const of = async (p: { id: string }) => (await sql`select r.id from reports r join submissions s on s.id = r.submission_id join assignment_members am on am.id = s.assignment_member_id where am.member_id = ${p.id}`)[0]!.id as string;
    const [first, second] = [await of(w.temesgen), await of(w.meron)];
    await sql`update submissions set match_status = 'confirmed' where iro_id = (select id from iros where name = 'Cherkos IRO')`;
    await approveReport(first, w.admin, 1);
    const path = (await getReport(sql, first))!.pdf_path!;
    const token = (await createShare([first], w.admin)).split("/").pop()!;
    await expect(deleteReports([second, crypto.randomUUID()], w.admin)).rejects.toThrow(/no longer exists/);
    expect(await count("reports")).toBe(2); // all or nothing
    expect(await deleteReports([first], w.admin)).toBe(1);
    expect((await sql`select id from reports`).map((r) => r.id)).toEqual([second]);
    expect(await count("answers", `submission_id not in (select id from submissions)`)).toBe(0);
    expect(await openShare(token)).toBeNull();
    await expect(loadPdf(path)).rejects.toThrow();
    expect(await count("messages", `member_id = '${w.temesgen.id}' and body ilike '%cherkos%'`)).toBe(0); // also not in the chat log
    expect(await count("messages", `member_id = '${w.meron.id}' and body ilike '%ayat%'`)).toBeGreaterThan(0);
    expect((await sql`select name from iros`).map((i) => i.name)).toEqual(["Ayat IRO"]);
    expect(await count("notifications", `href = '/reports/${first}'`)).toBe(0);
    expect(await count("audit_log", "action = 'delete' and entity = 'report'")).toBe(1);
    expect(await count("assignments", `id = '${a}'`)).toBe(1);
    await deleteReports([second], w.admin);
    expect(await count("assignments")).toBe(0); // nothing is left of it
    expect(await count("team_members")).toBe(3);
  });
  it("lets a person who is still working continue after one of two reports is deleted", async () => {
    await assign(w, [w.meron.id]);
    await runJobs();
    await answerAll(w.meron, NEW_IRO("Ayat IRO", "Ayat"));
    await tap(w.meron, "Submit");
    await sql.begin(async (tx) => { for (const s of await tx`select id from submissions`) await requestReport(tx, s.id); });
    await runJobs();
    await tap(w.meron, "Yes");
    await answerAll(w.meron, NEW_IRO("Bole IRO", "Bole"));
    await deleteReports([(await sql`select id from reports`)[0]!.id], w.admin);
    await tap(w.meron, "Submit");
    await tap(w.meron, "Yes"); // a third place gets a free number
    await answerAll(w.meron, NEW_IRO("Gerji IRO", "Gerji"));
    await tap(w.meron, "Submit");
    await tap(w.meron, "No");
    await runJobs();
    expect(await count("reports", "status = 'ready'")).toBe(2);
  });
});

describe("cancelling a visit", () => {
  it("deletes a visit nobody reported, also with half an answer", async () => {
    const a = await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await tap(w.meron, "Start");
    await send(w.meron, { text: "Ayat IRO" });
    const { buttons } = await lastOut(w.meron);
    expect(await cancelVisit(a, w.admin)).toBe("deleted");
    for (const t of ["assignments", "submissions", "answers", "messages"]) expect(await count(t)).toBe(0);
    await send(w.meron, { action: buttons[0]!.id }); // an old button in the chat does no harm
    expect((await lastOut(w.meron)).body).toMatch(/no open questionnaire/);
    await expect(cancelVisit(a, w.admin)).rejects.toThrow(/no longer exists/);
  });
  it("keeps received reports and stops waiting for the rest", async () => {
    const a = await assign(w, [w.temesgen.id, w.meron.id]);
    await runJobs();
    await complete(w.temesgen, NEW_IRO("Cherkos IRO", "Cherkos"));
    expect(await cancelVisit(a, w.admin)).toBe("closed");
    await runJobs();
    expect(await statuses(a)).toEqual({ Temesgen: "submitted", Meron: "excused" });
    expect(await count("reports", "status = 'ready'")).toBe(1);
  });
});

describe("one-press setup", () => {
  it("updates an older database, keeps the old questions, and can run twice", async () => {
    expect(await needsUpdate()).toBe(false);
    await sql`drop table report_share_items, report_shares`;
    await sql`delete from questionnaire_templates where version > 1`;
    await sql`update questionnaire_templates set is_active = true`;
    expect(await needsUpdate()).toBe(true);
    await runUpdate(w.admin);
    await runUpdate(w.admin);
    expect((await sql`select q.position, q.key from questions q join questionnaire_templates t on t.id = q.template_id where t.is_active and t.visit_type = 'new_iro' order by 1`).map((q) => q.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(await needsUpdate()).toBe(false);
    expect((await sql`select visit_type, version, is_active from questionnaire_templates order by 1, 2`).map((t) => [t.visit_type, t.version, t.is_active])).toEqual([["new_iro", 1, false], ["new_iro", 2, false], ["new_iro", 3, false], ["new_iro", 4, false], ["new_iro", 5, true], ["follow_up", 1, false], ["follow_up", 2, false], ["follow_up", 3, true]]);
  });
  it("turns on automatic retries once, with the secret from the server", async () => {
    process.env.CRON_SECRET = "it's-secret";
    try {
      await expect(turnOnRetries("http://localhost", w.admin)).rejects.toThrow(/online app/);
      await turnOnRetries("https://solvex.invalid", w.admin);
      await turnOnRetries("https://solvex.invalid", w.admin);
      expect(await retriesOn()).toBe(true);
      const jobs = await sql`select schedule, command from cron.job where jobname = 'solvex-worker'`;
      expect(jobs).toHaveLength(1);
      await sql.unsafe(jobs[0]!.command); // the database accepts the command
    } finally { await sql`select cron.unschedule(jobid) from cron.job where jobname = 'solvex-worker'`; }
    expect(await retriesOn()).toBe(false);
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
