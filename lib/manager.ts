import crypto from "node:crypto";
import { json, sql, type Db, type Tx } from "./db";
import { isLive, missingEnv } from "./channels/config";
import { enqueue } from "./jobs";
import { notify } from "./notify";

// The manager connects to the Telegram bot once. After that, reports go to that chat as a PDF, but only
// when the administrator presses the send button.

export type ManagerChat = { chatId: string; username: string | null; name: string };
const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
const put = (db: Db, key: string, value: unknown) => db`insert into settings (key, value) values (${key}, ${json(value)}) on conflict (key) do update set value = excluded.value, updated_at = now()`;

export async function getManagerChat(db: Db = sql): Promise<ManagerChat | null> {
  const [r] = await db<{ value: ManagerChat }[]>`select value from settings where key = 'manager_chat'`;
  // A pretend phone from the simulator is worth nothing once Telegram is live.
  return r && !(isLive("telegram") && r.value.chatId.startsWith("sim-")) ? r.value : null;
}

/** The newest link is the only one that works. It works once and for 7 days. */
export async function createManagerInvite(): Promise<string> {
  const token = crypto.randomBytes(24).toString("base64url");
  await put(sql, "manager_invite", { hash: hash(token), expires: Date.now() + 7 * 86_400_000 });
  return missingEnv("telegram").length ? `/simulator?start=${token}` : `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=${token}`;
}

export async function connectManager(tx: Tx, token: string, from: { chatId: string; username?: string }): Promise<boolean> {
  const [i] = await tx<{ ok: boolean }[]>`
    delete from settings where key = 'manager_invite' and value->>'hash' = ${hash(token)} and (value->>'expires')::numeric > ${Date.now()} returning true as ok`;
  if (!i) return false;
  const [m] = await tx<{ name: string | null }[]>`select value->>'name' as name from settings where key = 'manager'`;
  await put(tx, "manager_chat", { chatId: from.chatId, username: from.username ?? null, name: m?.name || from.username || "Your manager" });
  await enqueue(tx, "greet_manager", { chatId: from.chatId }, { lane: "manager" });
  await notify(tx, { kind: "manager_connected", title: "Your manager is connected in Telegram", body: "Approved reports can now be sent there as a PDF.", href: "/reports", key: "manager_connected" });
  return true;
}

export const disconnectManager = () => sql`delete from settings where key in ('manager_chat', 'manager_invite')`;
