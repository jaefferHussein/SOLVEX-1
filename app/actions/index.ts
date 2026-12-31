"use server";
import { headers } from "next/headers";
import { z } from "zod";
import { adminAction, type ActionResult } from "@/lib/action";
import { cancelVisit as stopVisit, createAssignment, createInvite, excuse, markFinished, remind, remindAll } from "@/lib/assignments";
import { supabaseServer } from "@/lib/auth";
import { supabasePublic } from "@/lib/supabase-admin";
import { testAi } from "@/lib/ai";
import { isLive, simulatorEnabled } from "@/lib/channels/config";
import { requestReport } from "@/lib/completion";
import { handleInbound } from "@/lib/conversation";
import { json, sql } from "@/lib/db";
import { approveReport, getManager, queueDelivery, queueToChat, testEmail } from "@/lib/deliver";
import { parseAnswer, unknownAnswer } from "@/lib/engine";
import { addAlias, linkSubmission, recheckVisit } from "@/lib/iro";
import { enqueue } from "@/lib/jobs";
import { createManagerInvite, disconnectManager, getManagerChat } from "@/lib/manager";
import { queueMessage, setIntegration } from "@/lib/messages";
import { audit, clearNotification } from "@/lib/notify";
import { finishMember, loadContext, lockMember, saveAnswer, startSubmission, submitSubmission } from "@/lib/questionnaire";
import { addVersion, getReport, notifyAwaiting, refreshHeaders, SectionsSchema } from "@/lib/report";
import { deleteReports } from "@/lib/remove";
import { asPeriod } from "@/lib/overview";
import { runUpdate, turnOnRetries } from "@/lib/setup";
import { createShare, markShared, revokeShare } from "@/lib/share";
import { UserError, type AssignmentMember } from "@/lib/types";
import type { Tx } from "@/lib/db";

const id = z.guid();
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new UserError(r.error.issues[0]?.message ?? "Please check what you entered.");
  return r.data;
}

// ---- Team members ---------------------------------------------------------------

const MemberSchema = z.object({
  id: id.nullable(),
  full_name: z.string().trim().min(2, "Enter the full name.").max(100),
  whatsapp_number: z.string().trim().transform((s) => s.replace(/[\s()-]/g, "").replace(/^00/, "+").replace(/^0(?=[79]\d{8}$)/, "+251").replace(/^(?=251\d{9}$)/, "+"))
    .refine((s) => s === "" || /^\+[1-9]\d{7,14}$/.test(s), "Enter the WhatsApp number with country code, for example +251 911 234 567."),
  whatsapp_consent: z.boolean(),
  preferred_channel: z.enum(["whatsapp", "telegram"]).nullable(),
  is_available: z.boolean(),
});

export async function saveMember(input: unknown): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const m = parse(MemberSchema, input);
    const phone = m.whatsapp_number || null;
    const [taken] = phone ? await sql`select full_name from team_members where whatsapp_number = ${phone} and id is distinct from ${m.id}` : [];
    if (taken) throw new UserError(`${taken.full_name} already uses this WhatsApp number.`);
    const consent = phone !== null && m.whatsapp_consent;
    const [row] = m.id
      ? await sql<{ id: string }[]>`update team_members set full_name = ${m.full_name}, whatsapp_number = ${phone},
          whatsapp_consent_at = case when ${consent} then coalesce(whatsapp_consent_at, now()) end, preferred_channel = ${m.preferred_channel}, is_available = ${m.is_available}
          where id = ${m.id} returning id`
      : await sql<{ id: string }[]>`insert into team_members (full_name, whatsapp_number, whatsapp_consent_at, preferred_channel, is_available)
          values (${m.full_name}, ${phone}, ${consent ? new Date() : null}, ${m.preferred_channel}, ${m.is_available}) returning id`;
    if (!row) throw new UserError("This member no longer exists.");
    await audit(sql, admin.id, m.id ? "update" : "create", "team_member", row.id);
    return { message: `${m.full_name} is saved.`, id: row.id };
  });
}

export async function setMemberActive(memberId: string, active: boolean): Promise<ActionResult> {
  return adminAction(async (admin) => {
    await sql`update team_members set is_active = ${active} where id = ${parse(id, memberId)}`;
    await audit(sql, admin.id, active ? "activate" : "deactivate", "team_member", memberId);
    return { message: active ? "Member activated." : "Member deactivated. Old reports are kept." };
  });
}

export async function inviteTelegram(memberId: string): Promise<ActionResult> {
  return adminAction(async () => ({ data: await createInvite(parse(id, memberId)) }));
}

// ---- Assignments ----------------------------------------------------------------

const AssignmentSchema = z.object({
  clientKey: id,
  visitType: z.enum(["new_iro", "follow_up"]),
  presetIroId: id.nullable(),
  members: z.array(z.object({ id, channels: z.array(z.enum(["whatsapp", "telegram"])).max(2) })).min(1, "Select at least one team member."),
});

export async function newAssignment(input: unknown): Promise<ActionResult> {
  return adminAction(async (admin) => ({ id: await createAssignment(parse(AssignmentSchema, input), admin.id) }));
}
export async function remindMember(amId: string): Promise<ActionResult> {
  return adminAction(async (admin) => { await remind(parse(id, amId), admin.id); return { message: "Reminder is on its way." }; });
}
export async function remindEveryone(assignmentId: string): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const n = await remindAll(parse(id, assignmentId), admin.id);
    if (!n) throw new UserError("Nobody needs a reminder right now, or one was just sent.");
    return { message: `${n} reminder${n === 1 ? "" : "s"} on the way.` };
  });
}
export async function excuseMember(amId: string, reason: string): Promise<ActionResult> {
  return adminAction(async (admin) => { await excuse(parse(id, amId), reason, admin.id); return { message: "Marked as excused." }; });
}
export async function finishFor(amId: string): Promise<ActionResult> {
  return adminAction(async (admin) => { await markFinished(parse(id, amId), admin.id); return { message: "Marked as finished." }; });
}

// ---- My own report (internal form) ----------------------------------------------

/** Only the administrator's own questionnaire can be filled in here, never someone else's. */
async function ownMember(tx: Tx, amId: string, memberId: string | null): Promise<AssignmentMember> {
  const am = await lockMember(tx, parse(id, amId));
  if (am.member_id !== memberId || !am.channels.includes("internal")) throw new UserError("You can only fill in your own report.");
  if (am.status === "submitted" || am.status === "excused") throw new UserError("This report is already closed.");
  return am;
}

export async function saveOwnAnswer(amId: string, key: string, input: string | null): Promise<ActionResult> {
  return adminAction(async (admin) => {
    await sql.begin(async (tx) => {
      const am = await ownMember(tx, amId, admin.member_id);
      const ctx = am.current_submission_id ? (await loadContext(tx, am))! : await startSubmission(tx, am);
      const q = ctx.questions.find((x) => x.key === key);
      if (!q) throw new UserError("Unknown question.");
      const parsed = input === null ? unknownAnswer() : parseAnswer(q, input);
      if (!parsed.ok) throw new UserError(parsed.error);
      await saveAnswer(tx, ctx, key, parsed, "internal");
    });
  });
}
export async function submitOwn(amId: string): Promise<ActionResult> {
  return adminAction(async (admin) => {
    await sql.begin(async (tx) => {
      const am = await ownMember(tx, amId, admin.member_id);
      const ctx = await loadContext(tx, am);
      if (!ctx) throw new UserError("Please answer the questions first.");
      await submitSubmission(tx, ctx);
    });
    return { message: "Your report is saved." };
  });
}
export async function anotherOwn(amId: string, yes: boolean): Promise<ActionResult> {
  return adminAction(async (admin) => {
    await sql.begin(async (tx) => {
      const am = await ownMember(tx, amId, admin.member_id);
      if (am.step !== "another") throw new UserError("Please submit this report first.");
      if (yes) await startSubmission(tx, am);
      else await finishMember(tx, am);
    });
  });
}

// ---- Submissions, corrections, clarifications -----------------------------------

export async function correctAnswer(submissionId: string, key: string, input: string): Promise<ActionResult> {
  return adminAction(async (admin) => {
    await sql.begin(async (tx) => {
      const [q] = await tx<Parameters<typeof parseAnswer>[0][]>`
        select q.* from questions q join submissions s on s.template_id = q.template_id where s.id = ${parse(id, submissionId)} and q.key = ${key} and s.submitted_at is not null`;
      if (!q) throw new UserError("This answer cannot be corrected.");
      const parsed = parseAnswer(q, input);
      if (!parsed.ok) throw new UserError(parsed.error);
      await tx`insert into answer_corrections (submission_id, question_key, value, corrected_by) values (${submissionId}, ${key}, ${parsed.value === null ? null : json(parsed.value)}, ${admin.id})`;
      if (!parsed.unknown) await tx`update submission_flags set resolved_at = now() where submission_id = ${submissionId} and question_key = ${key} and kind = 'missing'`;
      await recheckVisit(tx, submissionId);
      await audit(tx, admin.id, "correct", "answer", submissionId, { key });
    });
    return { message: "Correction saved. The original answer is kept. Regenerate the report to use it." };
  });
}

export async function askClarification(submissionId: string, question: string, ownReply?: string): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const text = parse(z.string().trim().min(3, "Write your question.").max(500, "Please keep the question under 500 characters."), question);
    return sql.begin(async (tx) => {
      const [s] = await tx<{ am_id: string; member_id: string; channels: string[]; full_name: string; last: "whatsapp" | "telegram" | null }[]>`
        select am.id as am_id, am.member_id, am.channels, t.full_name,
          (select channel from answers where submission_id = s.id and channel in ('whatsapp', 'telegram') order by answered_at desc limit 1) as last
        from submissions s join assignment_members am on am.id = s.assignment_member_id join team_members t on t.id = am.member_id where s.id = ${parse(id, submissionId)} and s.submitted_at is not null`;
      if (!s) throw new UserError("This submission does not exist.");
      if (s.channels.includes("internal")) {
        const reply = parse(z.string().trim().min(1, "Write the answer.").max(3000), ownReply ?? "");
        await tx`insert into clarifications (submission_id, question, reply, replied_at) values (${submissionId}, ${text}, ${reply}, now())`;
        return { message: "Added. Regenerate the report to use it." };
      }
      const [c] = await tx<{ id: string }[]>`insert into clarifications (submission_id, question) values (${submissionId}, ${text}) returning id`;
      const first = s.full_name.split(" ")[0]!;
      const button = { id: `c:${c!.id}`, label: "Answer" };
      await queueMessage(tx, {
        memberId: s.member_id, amId: s.am_id, channel: s.last ?? (s.channels[0] as "whatsapp"),
        out: { text: `Hello ${first}. There is a question about your report:\n\n${text}\n\nPress Answer, then type your reply.`, buttons: [button], template: { name: "afors_clarify", params: [first, text], button } },
      });
      await audit(tx, admin.id, "clarify", "submission", submissionId);
      return { message: `Question sent to ${s.full_name}.` };
    });
  });
}

// ---- IROs -----------------------------------------------------------------------

const IroSchema = z.object({
  name: z.string().trim().min(2, "Enter the IRO name.").max(120), location: z.string().trim().max(200),
  branch_type: z.enum(["iro", "branch", "headquarters"]).nullable(), owner_name: z.string().trim().max(120).optional(),
});

async function settleIro(tx: Tx, iroId: string, adminId: string) {
  const subs = await tx<{ id: string; assignment_id: string }[]>`
    update submissions s set match_status = 'confirmed', match_note = null from assignment_members am
    where am.id = s.assignment_member_id and s.iro_id = ${iroId} and s.match_status in ('unconfirmed', 'matched') returning s.id, am.assignment_id`;
  for (const s of subs) await clearNotification(tx, `iro:${s.id}`);
  await refreshHeaders(tx, iroId, adminId);
  for (const a of new Set(subs.map((s) => s.assignment_id))) await notifyAwaiting(tx, a);
}

/** Answers "Which IRO did this person visit?": an existing one, or a new one with corrected details. */
export async function resolveSubmissionIro(submissionId: string, choice: { iroId: string } | { create: unknown }): Promise<ActionResult> {
  return adminAction(async (admin) => {
    await sql.begin(async (tx) => {
      const [s] = await tx<{ reported: string | null }[]>`
        select (select value #>> '{}' from answers where submission_id = s.id and question_key = 'iro_name') as reported from submissions s where s.id = ${parse(id, submissionId)} and s.submitted_at is not null for no key update`;
      if (!s) throw new UserError("This submission does not exist.");
      let iroId: string;
      if ("iroId" in choice) {
        const [i] = await tx<{ id: string }[]>`update iros set is_confirmed = true where id = ${parse(id, choice.iroId)} and merged_into is null returning id`;
        if (!i) throw new UserError("That IRO no longer exists.");
        iroId = i.id;
      } else {
        const n = parse(IroSchema, choice.create);
        const [i] = await tx<{ id: string }[]>`insert into iros (name, location, branch_type, is_confirmed) values (${n.name}, ${n.location}, ${n.branch_type}, true) returning id`;
        iroId = i!.id;
      }
      await linkSubmission(tx, submissionId, iroId, "confirmed", null);
      await addAlias(tx, iroId, s.reported); // the same spelling will match by itself next time
      await clearNotification(tx, `iro:${submissionId}`);
      await settleIro(tx, iroId, admin.id);
      await audit(tx, admin.id, "confirm_iro", "submission", submissionId, { iroId });
    });
    return { message: "IRO confirmed." };
  });
}

export async function saveIro(iroId: string, input: unknown): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const n = parse(IroSchema, input);
    await sql.begin(async (tx) => {
      const [old] = await tx<{ name: string }[]>`select name from iros where id = ${parse(id, iroId)} and merged_into is null for no key update`;
      if (!old) throw new UserError("That IRO no longer exists.");
      await addAlias(tx, iroId, old.name);
      await tx`update iros set name = ${n.name}, location = ${n.location}, branch_type = ${n.branch_type}, owner_name = ${n.owner_name === undefined ? tx`owner_name` : n.owner_name || null}, is_confirmed = true where id = ${iroId}`;
      await settleIro(tx, iroId, admin.id);
      await audit(tx, admin.id, "update", "iro", iroId, { from: old.name, to: n.name });
    });
    return { message: "IRO saved and confirmed." };
  });
}

export async function mergeIro(fromId: string, intoId: string): Promise<ActionResult> {
  return adminAction(async (admin) => {
    if (parse(id, fromId) === parse(id, intoId)) throw new UserError("Choose a different IRO.");
    await sql.begin(async (tx) => {
      const rows = await tx<{ id: string; name: string }[]>`select id, name from iros where id in (${fromId}, ${intoId}) and merged_into is null order by id for no key update`;
      if (rows.length !== 2) throw new UserError("One of these IROs no longer exists.");
      const subs = await tx<{ id: string }[]>`select id from submissions where iro_id = ${fromId}`;
      for (const s of subs) await linkSubmission(tx, s.id, intoId, "confirmed", null);
      await tx`delete from field_visits v where iro_id = ${fromId} and not exists (select 1 from submissions s where s.field_visit_id = v.id)`;
      await tx`update assignments set preset_iro_id = ${intoId} where preset_iro_id = ${fromId}`;
      await tx`insert into iro_aliases (iro_id, alias, normalized) select ${intoId}, alias, normalized from iro_aliases where iro_id = ${fromId} on conflict do nothing`;
      await tx`delete from iro_aliases where iro_id = ${fromId}`;
      await addAlias(tx, intoId, rows.find((r) => r.id === fromId)!.name);
      await tx`update iros set merged_into = ${intoId} where id = ${fromId}`;
      await tx`update iros set is_confirmed = true where id = ${intoId}`;
      await settleIro(tx, intoId, admin.id);
      await audit(tx, admin.id, "merge", "iro", fromId, { into: intoId, submissions: subs.length });
    });
    return { message: "Merged. All visits and reports were moved.", id: intoId };
  });
}

// ---- Reports --------------------------------------------------------------------

export async function generateEarly(submissionId: string): Promise<ActionResult> {
  return adminAction(async () => {
    await sql.begin(async (tx) => {
      const [s] = await tx`select 1 from submissions where id = ${parse(id, submissionId)} and submitted_at is not null`;
      if (!s) throw new UserError("This report is not submitted yet.");
      await requestReport(tx, submissionId);
    });
    return { message: "The report is being written." };
  });
}
export async function regenerate(reportId: string): Promise<ActionResult> {
  return adminAction(async (admin) => {
    await sql.begin(async (tx) => {
      const [r] = await tx`update reports set status = 'generating', approved_version = null, approved_by = null, approved_at = null, pdf_path = null, error = null
        where id = ${parse(id, reportId)} and status <> 'generating' returning id`;
      if (!r) throw new UserError("This report is already being written.");
      await enqueue(tx, "generate_report", { reportId }, { lane: `report:${reportId}` });
      await audit(tx, admin.id, "regenerate", "report", reportId);
    });
    return { message: "The report is being written again. Older versions are kept." };
  });
}
export async function editReport(reportId: string, expectedVersion: number, sections: unknown): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const next = parse(SectionsSchema, sections);
    await sql.begin(async (tx) => {
      const [r] = await tx<{ current_version: number; status: string }[]>`select current_version, status from reports where id = ${parse(id, reportId)} for no key update`;
      const report = await getReport(tx, reportId);
      if (!r || !report?.content || r.status === "generating") throw new UserError("This report cannot be edited right now.");
      if (r.current_version !== expectedVersion) throw new UserError("The report changed since you opened it. Reload the page to see the newest version.");
      await addVersion(tx, reportId, { ...report.content, sections: next }, "edit", admin.id);
      await notifyAwaiting(tx, report.assignment_id);
      await audit(tx, admin.id, "edit", "report", reportId);
    });
    return { message: "Changes saved." };
  });
}
export async function approve(reportId: string, version: number): Promise<ActionResult> {
  return adminAction(async (admin) => { await approveReport(parse(id, reportId), admin.id, version); return { message: "Report approved and PDF created." }; });
}
export async function sendReports(reportIds: string[], allowRepeat: boolean): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const ids = parse(z.array(id).min(1, "Select at least one report.").max(50), reportIds);
    const manager = await getManager();
    if (!manager?.email) throw new UserError("Add your manager's email in Settings first.");
    await sql.begin(async (tx) => { for (const r of [...new Set(ids)].sort()) await queueDelivery(tx, r, admin.id, manager, allowRepeat); });
    return { message: `${ids.length} report${ids.length === 1 ? "" : "s"} on the way to ${manager.name}.` };
  });
}

/** Makes a private link for the manager. Nothing is sent: the administrator passes the link on. */
export async function shareReports(reportIds: string[]): Promise<ActionResult> {
  return adminAction(async (admin) => ({ data: await createShare(parse(z.array(id).min(1, "Select at least one report.").max(50), reportIds), admin.id) }));
}
export async function removeReports(reportIds: string[]): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const n = await deleteReports(parse(z.array(id).min(1, "Select at least one report.").max(50), reportIds), admin.id);
    return { message: n === 1 ? "Report deleted." : `${n} reports deleted.` };
  });
}
export async function markSent(reportIds: string[]): Promise<ActionResult> {
  return adminAction(async (admin) => { await markShared(parse(z.array(id).min(1).max(50), reportIds), admin.id); return { message: "Marked as sent to your manager." }; });
}
export async function stopShare(shareId: string): Promise<ActionResult> {
  return adminAction(async (admin) => { await revokeShare(parse(id, shareId), admin.id); return { message: "The link is turned off." }; });
}

export async function inviteManager(): Promise<ActionResult> {
  return adminAction(async () => ({ data: await createManagerInvite() }));
}
export async function removeManagerChat(): Promise<ActionResult> {
  return adminAction(async (admin) => { await disconnectManager(); await audit(sql, admin.id, "disconnect", "settings", "manager_chat"); return { message: "Your manager is disconnected from Telegram." }; });
}
export async function sendToManagerChat(reportIds: string[], allowRepeat: boolean): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const ids = parse(z.array(id).min(1, "Select at least one report.").max(50), reportIds);
    const chat = await getManagerChat();
    if (!chat) throw new UserError("Connect your manager in Telegram first.");
    await sql.begin((tx) => queueToChat(tx, ids, admin.id, chat, allowRepeat));
    return { message: `The PDF is on its way to ${chat.name}.` };
  });
}

export async function sendOverview(period: string): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const chat = await getManagerChat();
    if (!chat) throw new UserError("Connect your manager in Telegram first.");
    await enqueue(sql, "send_overview", { chatId: chat.chatId, period: asPeriod(period) }, { lane: "manager" });
    await audit(sql, admin.id, "send", "overview", asPeriod(period));
    return { message: `The overall report is on its way to ${chat.name}.` };
  });
}

export async function cancelVisit(assignmentId: string): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const r = await stopVisit(parse(id, assignmentId), admin.id);
    return { data: r, message: r === "deleted" ? "The visit is cancelled." : "Cancelled for the others. The reports you received are kept." };
  });
}

/** Needs the current password, so an unlocked phone is not enough. */
export async function changePassword(current: string, next: string): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const pw = parse(z.string().min(10, "The new password needs at least 10 characters.").max(72, "The new password is too long. Use at most 72 characters."), next);
    if (pw === current) throw new UserError("Choose a password that is different from the current one.");
    const { error: wrong } = await supabasePublic().auth.signInWithPassword({ email: admin.email, password: parse(z.string(), current) });
    if (wrong) throw new UserError(wrong.status === 400 ? "The current password is not correct." : "The password cannot be checked right now. Please try again in a moment.");
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) throw new UserError(error.code === "weak_password" ? "This password is too easy to guess. Choose a longer or less common one." : "The password could not be changed. Log out, log in again and try once more.");
    await supabase.auth.signOut({ scope: "others" });
    await audit(sql, admin.id, "change_password", "profile", admin.id);
    return { message: "Your password is changed. Use the new one next time you log in." };
  });
}

/** The X on the home page. Nothing is deleted, and the visit comes back when its reports are ready. */
export async function hideReminder(assignmentId: string, phase: "pending" | "done"): Promise<ActionResult> {
  return adminAction(async () => {
    const value = json({ [parse(id, assignmentId)]: parse(z.enum(["pending", "done"]), phase) });
    await sql`insert into settings (key, value) values ('hidden_reminders', ${value}) on conflict (key) do update set value = settings.value || excluded.value, updated_at = now()`;
    return { message: "Hidden. You can still find it in Assignments." };
  });
}

// ---- Notifications ----------------------------------------------------------------

export async function markRead(notificationId: string | "all"): Promise<ActionResult> {
  return adminAction(async () => {
    if (notificationId === "all") await sql`update notifications set read_at = now() where read_at is null`;
    else await sql`update notifications set read_at = now() where id = ${parse(id, notificationId)} and read_at is null`;
  });
}

// ---- Settings ---------------------------------------------------------------------

export async function saveManager(input: unknown): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const m = parse(z.object({
      name: z.string().trim().min(2, "Enter your manager's name.").max(100),
      email: z.union([z.literal(""), z.email("Enter a valid email address for your manager.")]),
      telegram: z.string().trim().transform((v) => v.replace(/^(https?:\/\/)?t\.me\//i, "").replace(/^@/, "")).refine((v) => v === "" || /^[a-z]\w{3,31}$/i.test(v), "Enter the Telegram username, for example @sara_manager."),
    }), input);
    await saveSetting("manager", m);
    await sql`update settings set value = jsonb_set(value, '{name}', ${json(m.name)}::jsonb) where key = 'manager_chat'`;
    await audit(sql, admin.id, "update", "settings", "manager");
    return { message: `${m.name} is saved as your manager.` };
  });
}
const saveSetting = (key: string, value: unknown) => sql`insert into settings (key, value) values (${key}, ${json(value)}) on conflict (key) do update set value = excluded.value, updated_at = now()`;

export async function saveAdminChannel(input: unknown): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const channel = parse(z.enum(["whatsapp", "telegram"]).nullable(), input);
    if (channel) {
      const [me] = await sql<{ whatsapp_number: string | null; whatsapp_consent_at: Date | null; telegram_chat_id: string | null }[]>`select * from team_members where profile_id = ${admin.id}`;
      if (channel === "whatsapp" && !(me?.whatsapp_number && me.whatsapp_consent_at)) throw new UserError("Add your own WhatsApp number in Team Members first.");
      if (channel === "telegram" && !me?.telegram_chat_id) throw new UserError("Connect your own Telegram in Team Members first.");
    }
    await saveSetting("admin_channel", { channel });
    await audit(sql, admin.id, "update", "settings", "admin_channel");
    return { message: "Settings saved." };
  });
}

export async function updateDatabase(): Promise<ActionResult> {
  return adminAction(async (admin) => { await runUpdate(admin.id); return { message: "Done. The newest questions are ready." }; });
}
export async function enableRetries(): Promise<ActionResult> {
  return adminAction(async (admin) => {
    // The fixed address, not the one of a single deployment, which can be protected or old.
    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? (await headers()).get("host");
    await turnOnRetries(`${process.env.VERCEL ? "https" : "http"}://${host}`, admin.id);
    return { message: "Automatic retries are on." };
  });
}

export async function testIntegration(provider: "whatsapp" | "telegram" | "email" | "ai"): Promise<ActionResult> {
  return adminAction(async (admin) => {
    parse(z.enum(["whatsapp", "telegram", "email", "ai"]), provider);
    if (!isLive(provider)) throw new UserError("Add the credentials first. Simulated sending cannot be verified.");
    if (provider === "email" || provider === "ai") {
      try {
        if (provider === "email") await testEmail(admin.email);
        else await testAi();
        await setIntegration(sql, provider, null);
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        await setIntegration(sql, provider, error);
        throw new UserError(`The test failed: ${error}`);
      }
      return { message: provider === "email" ? `Test email accepted for ${admin.email}. Please check that it arrived.` : "The AI answered. Verified." };
    }
    const [me] = await sql<{ id: string; whatsapp_number: string | null; telegram_chat_id: string | null }[]>`select * from team_members where profile_id = ${admin.id}`;
    if (!me || !(provider === "whatsapp" ? me.whatsapp_number : me.telegram_chat_id)) throw new UserError("Set up this channel on your own member profile first. The test message goes to you.");
    const text = "This is a test from EXM.";
    await queueMessage(sql, { memberId: me.id, channel: provider, test: true, out: { text, template: { name: "afors_notice", params: [text] } } });
    return { message: provider === "whatsapp" ? "Test sent. It becomes Verified when Meta reports that it was delivered." : "Test sent." };
  });
}

/** Changing a question makes a new version, so earlier submissions keep the wording they answered. */
export async function saveQuestions(visitType: "new_iro" | "follow_up", prompts: Record<string, string>): Promise<ActionResult> {
  return adminAction(async (admin) => {
    const wording = parse(z.record(z.string(), z.string().trim().min(3, "A question cannot be empty.").max(500)), prompts);
    await sql.begin(async (tx) => {
      const [old] = await tx<{ id: string; version: number }[]>`select id, version from questionnaire_templates where visit_type = ${visitType} and is_active for no key update`;
      await tx`update questionnaire_templates set is_active = false where id = ${old!.id}`;
      const [t] = await tx<{ id: string }[]>`insert into questionnaire_templates (visit_type, version) values (${visitType}, ${old!.version + 1}) returning id`;
      await tx`insert into questions (template_id, position, key, kind, prompt, options, required, show_if) select ${t!.id}, position, key, kind, prompt, options, required, show_if from questions where template_id = ${old!.id}`;
      for (const [key, prompt] of Object.entries(wording)) await tx`update questions set prompt = ${prompt} where template_id = ${t!.id} and key = ${key}`;
      await audit(tx, admin.id, "update", "questionnaire", visitType, { version: old!.version + 1 });
    });
    return { message: "Questions saved. They apply to visits started from now on." };
  });
}

// ---- Simulator --------------------------------------------------------------------

/** Acts as the team member's phone. Uses the same handler as the real webhooks. */
export async function simulateInbound(memberId: string, channel: "whatsapp" | "telegram", input: { text?: string; action?: string }): Promise<ActionResult> {
  return adminAction(async () => {
    if (!simulatorEnabled() || isLive(channel)) throw new UserError("The simulator is off because this channel is live.");
    const [m] = await sql<{ whatsapp_number: string | null; telegram_chat_id: string | null }[]>`select whatsapp_number, telegram_chat_id from team_members where id = ${parse(id, memberId)}`;
    const from = channel === "whatsapp" ? m?.whatsapp_number : m?.telegram_chat_id;
    if (!from) throw new UserError("This channel is not set up for this person.");
    await handleInbound({ channel, eventId: `sim-${crypto.randomUUID()}`, from, text: input.text, action: input.action });
  });
}
export async function simulateTelegramStart(token: string): Promise<ActionResult> {
  return adminAction(async () => {
    if (isLive("telegram")) throw new UserError("Telegram is live. Open the link in Telegram.");
    const chat = `sim-${crypto.randomUUID()}`;
    await handleInbound({ channel: "telegram", eventId: `sim-${crypto.randomUUID()}`, from: chat, text: `/start ${token}` });
    const [m] = await sql<{ id: string }[]>`select id from team_members where telegram_chat_id = ${chat}`;
    if (!m && (await getManagerChat())?.chatId === chat) return { message: "Your manager is connected (simulated)." };
    if (!m) throw new UserError("This invite link is used or expired. Create a new one.");
    return { id: m.id, message: "Telegram connected (simulated)." };
  });
}
