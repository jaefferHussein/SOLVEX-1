import crypto from "node:crypto";
import { sql, type Tx } from "./db";
import { missingEnv, whatsappOn } from "./channels/config";
import { checkCompletion } from "./completion";
import { hashToken } from "./conversation";
import { queueMessage } from "./messages";
import { audit } from "./notify";
import { finishMember, lockMember, startMessage } from "./questionnaire";
import { longDate, today } from "./time";
import { UserError, VISIT_LABEL, type AssignmentMember, type Channel, type ChatChannel, type VisitType } from "./types";

export type NewAssignment = { clientKey: string; visitType: VisitType; presetIroId: string | null; members: { id: string; channels: ChatChannel[] }[] };
type Member = { id: string; full_name: string; whatsapp_number: string | null; whatsapp_consent_at: Date | null; telegram_chat_id: string | null; profile_id: string | null };

export async function createAssignment(input: NewAssignment, adminId: string): Promise<string> {
  if (!input.members.length) throw new UserError("Select at least one team member.");
  if (new Set(input.members.map((m) => m.id)).size !== input.members.length) throw new UserError("The same person is selected twice.");
  return sql.begin(async (tx) => {
    const [a] = await tx<{ id: string }[]>`
      insert into assignments (visit_type, assignment_date, preset_iro_id, client_key, created_by)
      values (${input.visitType}, ${today()}, ${input.visitType === "follow_up" ? input.presetIroId : null}, ${input.clientKey}, ${adminId})
      on conflict (client_key) do nothing returning id`;
    // The same button press arrived twice: return the first result and send nothing again.
    if (!a) return (await tx<{ id: string }[]>`select id from assignments where client_key = ${input.clientKey}`)[0]!.id;
    for (const chosen of input.members) {
      const [m] = await tx<Member[]>`select * from team_members where id = ${chosen.id} and is_active`;
      if (!m) throw new UserError("One of the selected members is no longer active.");
      const internal = m.profile_id !== null;
      const channels: Channel[] = internal ? ["internal"] : [...new Set(chosen.channels)];
      if (!channels.length) throw new UserError(whatsappOn() ? `Choose WhatsApp or Telegram for ${m.full_name}.` : `Telegram is not connected for ${m.full_name}. Send an invite link from Team Members.`);
      if (channels.includes("whatsapp") && !whatsappOn()) throw new UserError("WhatsApp is turned off. Use Telegram.");
      if (channels.includes("whatsapp") && (!m.whatsapp_number || !m.whatsapp_consent_at)) throw new UserError(`WhatsApp is not set up for ${m.full_name}.`);
      if (channels.includes("telegram") && !m.telegram_chat_id) throw new UserError(`Telegram is not connected for ${m.full_name}.`);
      const [am] = await tx<{ id: string }[]>`insert into assignment_members (assignment_id, member_id, channels) values (${a.id}, ${m.id}, ${channels}::channel[]) returning id`;
      if (internal) continue;
      const first = m.full_name.split(" ")[0]!, visit = VISIT_LABEL[input.visitType], day = longDate(today());
      for (const channel of channels as ChatChannel[]) {
        await queueMessage(tx, {
          memberId: m.id, amId: am!.id, channel,
          out: {
            ...startMessage(am!.id, firstMessage(first, visit, day)),
            template: { name: "afors_start", params: [first, visit, day], button: { id: `go:${am!.id}`, label: "Start" } },
          },
        });
      }
    }
    await audit(tx, adminId, "create", "assignment", a.id, { members: input.members.length });
    return a.id;
  });
}

export const firstMessage = (name: string, visit: string, day: string) =>
  `Hello ${name}. Please report your ${visit} visit for ${day}. It takes about 5 minutes. Press Start when you are ready.`;

export async function remind(amId: string, adminId: string) {
  await sql.begin(async (tx) => {
    const am = await lockMember(tx, amId);
    if (["submitted", "excused"].includes(am.status)) throw new UserError("This person has already finished.");
    if (am.channels.includes("internal")) throw new UserError("This is your own report. Open it to continue.");
    const [r] = await tx`select 1 from assignment_members where id = ${amId} and last_reminder_at > now() - interval '1 minute'`;
    if (r) throw new UserError("A reminder was sent less than a minute ago.");
    await sendReminder(tx, am);
    await tx`update assignment_members set last_reminder_at = now() where id = ${amId}`;
    await audit(tx, adminId, "remind", "assignment_member", amId);
  });
}

async function sendReminder(tx: Tx, am: AssignmentMember) {
  const [m] = await tx<{ full_name: string }[]>`select full_name from team_members where id = ${am.member_id}`;
  const first = m!.full_name.split(" ")[0]!;
  const button = { id: `go:${am.id}`, label: "Continue" };
  for (const channel of am.channels as ChatChannel[]) {
    await queueMessage(tx, {
      memberId: am.member_id, amId: am.id, channel,
      out: {
        text: `Reminder for ${first}: your visit report is not finished yet. Press Continue to go on where you stopped.`,
        buttons: [button], template: { name: "afors_continue", params: [first], button },
      },
    });
  }
}

export async function remindAll(assignmentId: string, adminId: string): Promise<number> {
  const rows = await sql<{ id: string }[]>`
    select id from assignment_members where assignment_id = ${assignmentId} and status not in ('submitted', 'excused') and not 'internal' = any(channels)
      and (last_reminder_at is null or last_reminder_at < now() - interval '1 minute')`;
  for (const r of rows) await remind(r.id, adminId);
  return rows.length;
}

export async function excuse(amId: string, reason: string, adminId: string) {
  if (!reason.trim()) throw new UserError("Please give a reason.");
  await sql.begin(async (tx) => {
    const am = await lockMember(tx, amId);
    if (["submitted", "excused"].includes(am.status)) throw new UserError("This person has already finished.");
    const [done] = await tx`select 1 from submissions where assignment_member_id = ${amId} and submitted_at is not null`;
    if (done) throw new UserError("This person already submitted a report. Use “Mark as finished” instead.");
    await tx`update assignment_members set status = 'excused', excused_reason = ${reason.trim()}, step = 'done' where id = ${amId}`;
    await checkCompletion(tx, am.assignment_id);
    await audit(tx, adminId, "excuse", "assignment_member", amId, { reason });
  });
}

/** Stops waiting. Reports already received stay; without any, the whole visit is deleted. */
export async function cancelVisit(assignmentId: string, adminId: string): Promise<"deleted" | "closed"> {
  const deleted = await sql.begin(async (tx) => {
    const members = await tx<{ id: string }[]>`select id from assignment_members where assignment_id = ${assignmentId} order by id for no key update`;
    if (!members.length) throw new UserError("This visit no longer exists.");
    const [done] = await tx`select 1 from submissions where assignment_member_id = any(${members.map((m) => m.id)}) and submitted_at is not null limit 1`;
    if (done) return false;
    // What people typed in the chat is not tied to the visit, so it is removed by person and time.
    await tx`delete from messages m using assignment_members am, assignments a where am.id = any(${members.map((x) => x.id)}) and a.id = am.assignment_id
      and m.member_id = am.member_id and m.direction = 'in' and m.created_at >= a.created_at`;
    await tx`delete from assignments where id = ${assignmentId}`; // questions, unfinished answers and messages follow
    await tx`delete from notifications where href like ${`/assignments/${assignmentId}%`}`;
    await audit(tx, adminId, "cancel", "assignment", assignmentId, { deleted: true });
    return true;
  });
  if (deleted) return "deleted";
  const open = await sql<{ id: string; reported: boolean }[]>`
    select am.id, exists (select 1 from submissions s where s.assignment_member_id = am.id and s.submitted_at is not null) as reported
    from assignment_members am where am.assignment_id = ${assignmentId} and am.status not in ('submitted', 'excused')`;
  for (const m of open) await (m.reported ? markFinished(m.id, adminId) : excuse(m.id, "Visit cancelled", adminId));
  return "closed";
}

/** For someone who submitted a report but never answered "Did you visit another location?". */
export async function markFinished(amId: string, adminId: string) {
  await sql.begin(async (tx) => {
    const am = await lockMember(tx, amId);
    if (["submitted", "excused"].includes(am.status)) return;
    const [done] = await tx`select 1 from submissions where assignment_member_id = ${amId} and submitted_at is not null`;
    if (!done) throw new UserError("This person has not submitted a report yet.");
    await finishMember(tx, am);
    await audit(tx, adminId, "mark_finished", "assignment_member", amId);
  });
}

export async function createInvite(memberId: string): Promise<string> {
  const token = crypto.randomBytes(24).toString("base64url");
  await sql`insert into telegram_link_tokens (token_hash, member_id, expires_at) values (${hashToken(token)}, ${memberId}, now() + interval '7 days')`;
  if (missingEnv("telegram").length) return `${process.env.APP_URL ?? ""}/simulator?start=${token}`;
  return `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=${token}`;
}
