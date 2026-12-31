import { json, sql, type Db } from "./db";
import { enqueue } from "./jobs";
import { isLive } from "./channels/config";
import { sendTelegram } from "./channels/telegram";
import { sendWhatsapp } from "./channels/whatsapp";
import type { StatusUpdate } from "./channels/types";
import { notify } from "./notify";
import { PermanentError } from "./jobs";
import { CHANNEL_LABEL, type ChatChannel, type OutMessage } from "./types";

/** Saves the message and its send job in the caller's transaction, so neither can exist without the other. */
export async function queueMessage(
  db: Db,
  m: { memberId: string; amId?: string | null; channel: ChatChannel; out: OutMessage; test?: boolean },
) {
  const [row] = await db<{ id: string }[]>`
    insert into messages (member_id, assignment_member_id, channel, direction, body, payload, status, simulated)
    values (${m.memberId}, ${m.amId ?? null}, ${m.channel}, 'out', ${m.out.text}, ${json({ ...m.out, test: m.test })}, 'queued', ${!isLive(m.channel)})
    returning id`;
  await enqueue(db, "send_message", { messageId: row!.id }, { lane: `member:${m.memberId}`, dedupe: `msg:${row!.id}` });
}

type Row = {
  id: string; channel: ChatChannel; payload: OutMessage & { test?: boolean }; status: string; assignment_member_id: string | null;
  whatsapp_number: string | null; telegram_chat_id: string | null; window_open: boolean; member_id: string; full_name: string;
};

export async function sendQueuedMessage({ messageId }: Record<string, string>) {
  const [m] = await sql<Row[]>`
    select m.id, m.channel, m.payload, m.status, m.assignment_member_id, m.member_id, t.full_name, t.whatsapp_number, t.telegram_chat_id,
      exists (select 1 from messages i where i.member_id = m.member_id and i.channel = 'whatsapp' and i.direction = 'in'
              and i.created_at > now() - interval '23 hours 55 minutes') as window_open
    from messages m join team_members t on t.id = m.member_id where m.id = ${messageId!}`;
  if (!m || m.status !== "queued") return;
  const live = isLive(m.channel);
  const to = m.channel === "whatsapp" ? m.whatsapp_number : m.telegram_chat_id;
  if (!to) throw new PermanentError(`${CHANNEL_LABEL[m.channel]} is not set up for this person.`);
  let providerId: string;
  if (!live) providerId = `sim-${m.id}`;
  else if (m.channel === "whatsapp") providerId = await sendWhatsapp(to, m.payload, m.window_open);
  else providerId = await sendTelegram(to, m.payload);
  await sql.begin(async (tx) => {
    await tx`update messages set status = 'sent', provider_message_id = ${providerId}, simulated = ${!live}, updated_at = now() where id = ${m.id}`;
    if (m.assignment_member_id) {
      await tx`update assignment_members set status = 'sent', sent_at = coalesce(sent_at, now()) where id = ${m.assignment_member_id} and status in ('not_sent', 'failed')`;
    }
    // Telegram confirms by accepting. WhatsApp is only proven once Meta reports the test message as delivered.
    if (live && m.payload.test && m.channel === "telegram") await setIntegration(tx, "telegram", null);
  });
}

export async function setIntegration(db: Db, provider: string, error: string | null) {
  await db`insert into integrations (provider, verified_at, last_error) values (${provider}, ${error ? null : new Date()}, ${error})
    on conflict (provider) do update set verified_at = case when ${error === null} then now() else integrations.verified_at end, last_error = ${error}, updated_at = now()`;
}

export async function messageFailed(messageId: string, error: string) {
  await sql.begin(async (tx) => {
    const [m] = await tx<{ channel: ChatChannel; member_id: string; assignment_member_id: string | null; full_name: string; assignment_id: string | null; test: boolean | null }[]>`
      update messages m set status = 'failed', error = ${error}, updated_at = now()
      from team_members t where m.id = ${messageId} and t.id = m.member_id
      returning m.channel, m.member_id, m.assignment_member_id, t.full_name, (m.payload->>'test')::boolean as test,
        (select assignment_id from assignment_members a where a.id = m.assignment_member_id) as assignment_id`;
    if (!m) return;
    if (m.test) await setIntegration(tx, m.channel, error);
    if (m.assignment_member_id) {
      // Only "Failed" when no message reached them on any channel for this assignment.
      await tx`update assignment_members am set status = 'failed' where id = ${m.assignment_member_id} and status in ('not_sent', 'sent')
        and not exists (select 1 from messages x where x.assignment_member_id = am.id and x.direction = 'out' and x.status in ('queued', 'sent', 'delivered', 'read'))`;
    }
    await notify(tx, {
      kind: m.channel === "whatsapp" ? "failed_whatsapp" : "failed_telegram",
      title: `${CHANNEL_LABEL[m.channel]} message to ${m.full_name} failed`,
      body: error,
      href: m.assignment_id ? `/assignments/${m.assignment_id}` : "/settings",
      key: `failed:${m.channel}:${m.assignment_member_id ?? m.member_id}`,
    });
  });
}

const RANK = { queued: 0, sent: 1, delivered: 2, read: 3 } as Record<string, number>;

export async function applyStatus(channel: ChatChannel, s: StatusUpdate) {
  const [m] = await sql<{ id: string; status: string; test: boolean | null }[]>`
    select id, status, (payload->>'test')::boolean as test from messages where channel = ${channel} and direction = 'out' and provider_message_id = ${s.providerId}`;
  if (!m || m.status === "failed") return;
  if (s.status === "failed") return messageFailed(m.id, s.error || "The provider reported that the message was not delivered.");
  // Updates can arrive out of order; never go backwards from "read" to "delivered".
  if ((RANK[s.status] ?? 0) > (RANK[m.status] ?? 0)) await sql`update messages set status = ${s.status}, updated_at = now() where id = ${m.id}`;
  if (m.test && s.status !== "sent") await setIntegration(sql, channel, null);
}
