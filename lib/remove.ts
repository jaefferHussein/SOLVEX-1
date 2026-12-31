import { sql, type Tx } from "./db";
import { recheckVisit } from "./iro";
import { audit } from "./notify";
import { removePdfs } from "./supabase-admin";
import { UserError } from "./types";

/**
 * Deletes reports for good: the text, the answers behind it, its PDFs and its place in manager links.
 * Places and visits that only existed because of a deleted report go too, so test data leaves nothing behind.
 */
export async function deleteReports(reportIds: string[], adminId: string): Promise<number> {
  const ids = [...new Set(reportIds)].sort();
  const files = await sql.begin(async (tx) => {
    const paths: string[] = [];
    for (const id of ids) paths.push(...(await deleteOne(tx, id, adminId)));
    return paths;
  });
  // Only after the database agreed. A file that stays behind is private and no longer linked to anything.
  await removePdfs([...new Set(files)]).catch((e) => console.error("PDF not removed", e instanceof Error ? e.message : e));
  return ids.length;
}

async function deleteOne(tx: Tx, reportId: string, adminId: string): Promise<string[]> {
  const [r] = await tx<{ status: string; submission_id: string; am_id: string; assignment_id: string; iro_id: string | null; field_visit_id: string | null; name: string; place: string | null }[]>`
    select r.status, s.id as submission_id, am.id as am_id, am.assignment_id, s.iro_id, s.field_visit_id, t.full_name as name, i.name as place
    from reports r join submissions s on s.id = r.submission_id join assignment_members am on am.id = s.assignment_member_id join team_members t on t.id = am.member_id
    left join iros i on i.id = s.iro_id where r.id = ${reportId} for no key update of r, am`;
  if (!r) throw new UserError("One of these reports no longer exists. Reload the page.");
  const [sending] = await tx`select 1 from report_deliveries where report_id = ${reportId} and status = 'queued' and created_at > now() - interval '10 minutes'`;
  if (sending) throw new UserError(`${r.name}'s report is being sent right now. Please try again in a minute.`);
  const files = await tx<{ path: string }[]>`
    select pdf_path as path from reports where id = ${reportId} and pdf_path is not null union select pdf_path from report_deliveries where report_id = ${reportId}
    union select pdf_path from report_share_items where report_id = ${reportId}`;

  await tx`update assignment_members set step = 'start', current_key = null, current_submission_id = null where id = ${r.am_id} and current_submission_id = ${r.submission_id} and status not in ('submitted', 'excused')`;
  // The chat log repeats the answers, so that part goes as well.
  await tx`delete from messages m using submissions s, assignment_members am where s.id = ${r.submission_id} and am.id = s.assignment_member_id and m.member_id = am.member_id
    and (m.assignment_member_id is null or m.assignment_member_id = am.id) and m.status <> 'queued' and m.created_at between s.created_at and coalesce(s.submitted_at, now())`;
  await tx`delete from submissions where id = ${r.submission_id}`; // answers, report, versions and link entries follow
  await tx`delete from notifications where href in (${`/submissions/${r.submission_id}`}, ${`/reports/${reportId}`})`;
  await tx`delete from report_shares s where not exists (select 1 from report_share_items i where i.share_id = s.id)`;

  if (r.field_visit_id) {
    const [other] = await tx<{ id: string }[]>`select id from submissions where field_visit_id = ${r.field_visit_id} limit 1`;
    if (other) await recheckVisit(tx, other.id);
    else await tx`delete from field_visits where id = ${r.field_visit_id}`;
  }
  if (r.iro_id) {
    await tx`delete from iros i where id = ${r.iro_id} and not is_confirmed and not exists (select 1 from submissions where iro_id = i.id) and not exists (select 1 from field_visits where iro_id = i.id)
      and not exists (select 1 from assignments where preset_iro_id = i.id) and not exists (select 1 from iros x where x.merged_into = i.id)`;
  }
  const gone = await tx`delete from assignments a where id = ${r.assignment_id} and completed_at is not null
    and not exists (select 1 from submissions s join assignment_members am on am.id = s.assignment_member_id where am.assignment_id = a.id) returning 1`;
  if (gone.length) await tx`delete from notifications where href like ${`/assignments/${r.assignment_id}%`}`;
  await audit(tx, adminId, "delete", "report", reportId, { person: r.name, iro: r.place });
  return files.map((f) => f.path);
}
