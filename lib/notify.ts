import type { Db } from "./db";

export const NOTIFICATION_LABEL = {
  submission: "New submission",
  all_complete: "All reports received",
  ready_for_ai: "Ready to be written",
  report_ready: "Report ready for review",
  missing_info: "Missing information",
  contradiction: "Contradictory responses",
  iro_check: "IRO needs confirmation",
  failed_whatsapp: "WhatsApp delivery failed",
  failed_telegram: "Telegram delivery failed",
  pending_members: "Members pending",
  clarification: "Clarification received",
  awaiting_approval: "Awaiting approval",
  report_failed: "Report problem",
  manager_connected: "Manager connected",
} as const;
export type NotificationKind = keyof typeof NOTIFICATION_LABEL;

/** Creates a notification, or updates the existing one with the same key and marks it unread again. */
export async function notify(db: Db, n: { kind: NotificationKind; title: string; body?: string; href: string; key: string }) {
  await db`insert into notifications (kind, title, body, href, dedupe_key) values (${n.kind}, ${n.title}, ${n.body ?? ""}, ${n.href}, ${n.key})
    on conflict (dedupe_key) do update set title = excluded.title, body = excluded.body, href = excluded.href, read_at = null, updated_at = now()`;
}

export async function clearNotification(db: Db, key: string) {
  await db`update notifications set read_at = now(), updated_at = now() where dedupe_key = ${key} and read_at is null`;
}

export async function audit(db: Db, actor: string | null, action: string, entity: string, entityId: string, detail?: unknown) {
  await db`insert into audit_log (actor, action, entity, entity_id, detail) values (${actor}, ${action}, ${entity}, ${entityId}, ${detail === undefined ? null : db.json(detail as never)})`;
}
