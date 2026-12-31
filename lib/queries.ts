import { sql } from "./db";
import type { Channel, MatchStatus, MemberStatus, ReportStatus, VisitType } from "./types";

export type AssignmentCard = {
  id: string; visit_type: VisitType; assignment_date: string; completed_at: Date | null; created_at: Date;
  members: {
    id: string; member_id: string; full_name: string; internal: boolean; channels: Channel[]; status: MemberStatus; step: string; excused_reason: string | null; sent_at: string | null;
    last_reminder_at: string | null; has_submitted: boolean; iros: string | null; last_message: { status: string; channel: Channel; error: string | null; simulated: boolean } | null;
  }[];
  reports: { id: string; submission_id: string; status: ReportStatus }[];
};

/** Assignments with everything the banner and the status lists need. */
export async function getAssignments(filter: { id?: string; openOnly?: boolean; limit?: number; offset?: number }): Promise<AssignmentCard[]> {
  return sql<AssignmentCard[]>`
    select a.id, a.visit_type, a.assignment_date, a.completed_at, a.created_at,
      (select coalesce(json_agg(json_build_object(
          'id', am.id, 'member_id', t.id, 'full_name', t.full_name, 'internal', 'internal' = any(am.channels), 'channels', to_json(am.channels), 'status', am.status, 'step', am.step,
          'excused_reason', am.excused_reason, 'sent_at', am.sent_at, 'last_reminder_at', am.last_reminder_at,
          'has_submitted', exists (select 1 from submissions s where s.assignment_member_id = am.id and s.submitted_at is not null),
          'iros', (select string_agg(coalesce(i.name, (select value #>> '{}' from answers where submission_id = s.id and question_key = 'iro_name')), ', ' order by s.seq)
                   from submissions s left join iros i on i.id = s.iro_id where s.assignment_member_id = am.id),
          'last_message', (select json_build_object('status', m.status, 'channel', m.channel, 'error', m.error, 'simulated', m.simulated) from messages m
                           where m.assignment_member_id = am.id and m.direction = 'out' order by m.created_at desc limit 1)
        ) order by t.profile_id nulls last, t.full_name), '[]')
       from assignment_members am join team_members t on t.id = am.member_id where am.assignment_id = a.id) as members,
      (select coalesce(json_agg(json_build_object('id', r.id, 'submission_id', s.id, 'status', r.status) order by s.submitted_at), '[]')
       from reports r join submissions s on s.id = r.submission_id join assignment_members am on am.id = s.assignment_member_id where am.assignment_id = a.id) as reports
    from assignments a
    where ${filter.id ? sql`a.id = ${filter.id}` : filter.openOnly
      ? sql`(a.completed_at is null or exists (select 1 from reports r join submissions s on s.id = r.submission_id join assignment_members am on am.id = s.assignment_member_id
              where am.assignment_id = a.id and r.status <> 'sent'))` : sql`true`}
    order by a.created_at desc limit ${filter.limit ?? 50} offset ${filter.offset ?? 0}`;
}

export type ReportListRow = {
  id: string; submission_id: string; status: ReportStatus; date: string; visit_type: VisitType; full_name: string; member_id: string; iro_id: string | null; iro_name: string; location: string;
  match_status: MatchStatus; sent_at: Date | null; assignment_id: string;
};
export type ReportFilter = { q?: string; from?: string; to?: string; member?: string; iro?: string; visit?: string; status?: string; assignment?: string; ids?: string[] };

export async function listReports(f: ReportFilter, limit = 200, offset = 0): Promise<ReportListRow[]> {
  const like = f.q ? `%${f.q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  const day = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  return sql<ReportListRow[]>`
    select * from (
      select r.id, r.submission_id, r.status, a.assignment_date as date, a.visit_type, t.full_name, t.id as member_id, i.id as iro_id, s.match_status, r.sent_at, a.id as assignment_id, s.submitted_at,
        coalesce(i.name, (select value #>> '{}' from answers where submission_id = s.id and question_key = 'iro_name'), 'Unknown IRO') as iro_name,
        coalesce(i.location, (select value #>> '{}' from answers where submission_id = s.id and question_key = 'iro_location'), '') as location
      from reports r join submissions s on s.id = r.submission_id join assignment_members am on am.id = s.assignment_member_id join assignments a on a.id = am.assignment_id
      join team_members t on t.id = am.member_id left join iros i on i.id = s.iro_id) x
    where true
      ${like ? sql`and (full_name ilike ${like} or iro_name ilike ${like} or location ilike ${like})` : sql``}
      ${day(f.from) ? sql`and date >= ${day(f.from)}` : sql``} ${day(f.to) ? sql`and date <= ${day(f.to)}` : sql``}
      ${uuid(f.member) ? sql`and member_id = ${uuid(f.member)}` : sql``} ${uuid(f.iro) ? sql`and iro_id = ${uuid(f.iro)}` : sql``}
      ${uuid(f.assignment) ? sql`and assignment_id = ${uuid(f.assignment)}` : sql``}
      ${f.visit === "new_iro" || f.visit === "follow_up" ? sql`and visit_type = ${f.visit}` : sql``}
      ${f.status && ["generating", "ready", "approved", "sent", "generation_failed", "sending_failed"].includes(f.status) ? sql`and status = ${f.status}` : sql``}
      ${f.ids ? sql`and id = any(${f.ids.filter((v) => uuid(v))}::uuid[])` : sql``}
    order by date desc, submitted_at desc limit ${limit} offset ${offset}`;
}
