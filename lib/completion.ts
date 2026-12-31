import type { Tx } from "./db";
import { enqueue } from "./jobs";
import { queueMessage } from "./messages";
import { clearNotification, notify } from "./notify";
import type { ChatChannel } from "./types";

/**
 * Runs in the same transaction that finished or excused the last person. The row lock
 * makes two people finishing in the same second take turns, and completed_at makes
 * sure only one of them triggers the completion. It must be NO KEY UPDATE: a plain
 * FOR UPDATE deadlocks with the foreign key check both transactions already hold.
 */
export async function checkCompletion(tx: Tx, assignmentId: string) {
  const [a] = await tx<{ completed_at: Date | null }[]>`select completed_at from assignments where id = ${assignmentId} for no key update`;
  if (!a || a.completed_at) return;
  const [c] = await tx<{ total: number; submitted: number; excused: number }[]>`
    select count(*)::int as total, count(*) filter (where status = 'submitted')::int as submitted, count(*) filter (where status = 'excused')::int as excused
    from assignment_members where assignment_id = ${assignmentId}`;
  if (c!.submitted + c!.excused < c!.total) return;
  await tx`update assignments set completed_at = now() where id = ${assignmentId}`;
  await clearNotification(tx, `pending:${assignmentId}`);
  await clearNotification(tx, `ready_ai:${assignmentId}`);
  if (c!.submitted === 0) return; // everyone was excused: there is nothing to review

  const subs = await tx<{ id: string }[]>`
    select s.id from submissions s join assignment_members am on am.id = s.assignment_member_id where am.assignment_id = ${assignmentId} and s.submitted_at is not null`;
  for (const s of subs) await requestReport(tx, s.id);

  const title = c!.excused ? `${c!.submitted} of ${c!.total} reports received, ${c!.excused} excused` : "All team reports received";
  const body = c!.excused
    ? "Everyone who could report has submitted. The reports are being prepared for your review."
    : "All assigned team members have submitted their field reports. The reports are being prepared for your review.";
  await notify(tx, { kind: "all_complete", title, body, href: `/assignments/${assignmentId}/review`, key: `complete:${assignmentId}` });

  const [admin] = await tx<{ channel: ChatChannel | null; member_id: string | null }[]>`
    select value->>'channel' as channel, (select t.id from team_members t join profiles p on p.id = t.profile_id where p.role = 'admin' limit 1) as member_id
    from settings where key = 'admin_channel'`;
  if (admin?.channel && admin.member_id) {
    await queueMessage(tx, {
      memberId: admin.member_id, channel: admin.channel,
      out: { text: `SOLVEX: ${title}. ${body}`, template: { name: "afors_notice", params: [`${title}. ${body}`] } },
    });
  }
}

/** Starts AI generation for one submission. Asking twice does nothing. */
export async function requestReport(tx: Tx, submissionId: string) {
  const [created] = await tx<{ id: string }[]>`insert into reports (submission_id) values (${submissionId}) on conflict (submission_id) do nothing returning id`;
  if (created) await enqueue(tx, "generate_report", { reportId: created.id }, { lane: `report:${created.id}` });
}
