import crypto from "node:crypto";
import { hashToken } from "./conversation";
import { sql } from "./db";
import { audit } from "./notify";
import { clearReminders, type ReportContent } from "./report";
import { UserError } from "./types";

// Private links for the manager. Only the administrator makes them, and only for approved reports.

export const SHARE_DAYS = 30;
const missingTable = (e: unknown) => (e as { code?: string } | null)?.code === "42P01";

export async function createShare(reportIds: string[], adminId: string): Promise<string> {
  const ids = [...new Set(reportIds)];
  const token = crypto.randomBytes(32).toString("base64url");
  try {
    await sql.begin(async (tx) => {
      const [s] = await tx<{ id: string }[]>`insert into report_shares (token_hash, created_by, expires_at) values (${hashToken(token)}, ${adminId}, now() + ${SHARE_DAYS} * interval '1 day') returning id`;
      const items = await tx`
        insert into report_share_items (share_id, report_id, version, pdf_path)
        select ${s!.id}, id, approved_version, pdf_path from reports where id = any(${ids}::uuid[]) and status in ('approved', 'sent', 'sending_failed') returning 1`;
      if (!ids.length || items.length !== ids.length) throw new UserError("Only approved reports can be shared.");
      await audit(tx, adminId, "share", "report_share", s!.id, { reports: ids });
    });
  } catch (e) {
    if (missingTable(e)) throw new UserError("Links need one update first. Press “Update now” at the top of the page.");
    throw e;
  }
  return `/share/${token}`;
}

/** The administrator says the manager has the link. Until then the reports stay on the to-do list. */
export async function markShared(reportIds: string[], adminId: string) {
  await sql.begin(async (tx) => {
    const done = await tx<{ id: string }[]>`update reports set status = 'sent', sent_at = now(), error = null where id = any(${reportIds}::uuid[]) and status in ('approved', 'sending_failed') returning id`;
    const [ok] = await tx<{ n: number }[]>`select count(*)::int as n from reports where id = any(${reportIds}::uuid[]) and status = 'sent'`;
    if (ok!.n !== new Set(reportIds).size) throw new UserError("Only approved reports can be marked as sent.");
    for (const r of done) {
      await clearReminders(tx, r.id);
      await audit(tx, adminId, "mark_sent", "report", r.id, { by: "link" });
    }
  });
}

export async function revokeShare(shareId: string, adminId: string) {
  const [s] = await sql`update report_shares set revoked_at = now() where id = ${shareId} and revoked_at is null returning id`;
  if (!s) throw new UserError("This link is already turned off.");
  await audit(sql, adminId, "revoke", "report_share", shareId);
}

export type ActiveShare = { id: string; created_at: Date; expires_at: Date; last_opened_at: Date | null; reports: number };
export async function activeShares(reportIds: string[]): Promise<ActiveShare[]> {
  try {
    return await sql<ActiveShare[]>`
      select s.id, s.created_at, s.expires_at, s.last_opened_at, (select count(*)::int from report_share_items i where i.share_id = s.id) as reports from report_shares s
      where s.revoked_at is null and s.expires_at > now() and exists (select 1 from report_share_items i where i.share_id = s.id and i.report_id = any(${reportIds}::uuid[])) order by s.created_at desc`;
  } catch (e) {
    if (missingTable(e)) return [];
    throw e;
  }
}

export type SharedReport = { id: string; content: ReportContent; pdf_path: string; current: boolean };
/** What a link shows. A report that was changed after sharing stays hidden until it is approved and shared again. */
export async function openShare(token: string): Promise<SharedReport[] | null> {
  if (!/^[\w-]{43}$/.test(token)) return null;
  try {
    const [s] = await sql<{ id: string }[]>`update report_shares set last_opened_at = now() where token_hash = ${hashToken(token)} and revoked_at is null and expires_at > now() returning id`;
    if (!s) return null;
    return await sql<SharedReport[]>`
      select i.report_id as id, v.content, i.pdf_path, coalesce(r.approved_version = i.version, false) as current from report_share_items i join reports r on r.id = i.report_id
      join report_versions v on v.report_id = i.report_id and v.version = i.version where i.share_id = ${s.id} order by v.content->>'date', v.content->>'iroName'`;
  } catch (e) {
    if (missingTable(e)) return null;
    throw e;
  }
}
