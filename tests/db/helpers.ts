import crypto from "node:crypto";
import fs from "node:fs";
for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]!] ??= m[2];
}
if (!/@(127\.0\.0\.1|localhost):/.test(process.env.DATABASE_URL ?? "")) throw new Error("Database tests erase data. They only run against a local database.");
for (const k of ["TELEGRAM_BOT_TOKEN", "WHATSAPP_TOKEN", "ANTHROPIC_API_KEY", "SMTP_URL"]) delete process.env[k];

export const { sql } = await import("@/lib/db");
const { handleInbound } = await import("@/lib/conversation");
const { createAssignment } = await import("@/lib/assignments");
export const { runJobs } = await import("@/lib/jobs");
export const q = await import("@/lib/questionnaire");
const { parseAnswer } = await import("@/lib/engine");

export type Person = { id: string; from: string; channel: "whatsapp" | "telegram" };
export type World = { admin: string; jaeffer: string; temesgen: Person; meron: Person };

export async function reset(): Promise<World> {
  await useVersion(5);
  await sql`truncate report_shares, assignments, iros, team_members, notifications, jobs, inbound_events, settings, integrations, audit_log cascade`;
  await sql`delete from auth.users where email = 'test-admin@example.com'`;
  const admin = crypto.randomUUID();
  await sql`insert into auth.users (id, instance_id, aud, role, email) values (${admin}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test-admin@example.com')`;
  await sql`update profiles set role = 'admin', full_name = 'Jaeffer' where id = ${admin}`;
  const member = async (name: string, extra: object) => (await sql<{ id: string }[]>`insert into team_members ${sql({ full_name: name, ...extra })} returning id`)[0]!.id;
  return {
    admin,
    jaeffer: await member("Jaeffer", { profile_id: admin }),
    temesgen: { id: await member("Temesgen", { whatsapp_number: "+251911000001", whatsapp_consent_at: new Date() }), from: "+251911000001", channel: "whatsapp" },
    meron: { id: await member("Meron", { telegram_chat_id: "7001" }), from: "7001", channel: "telegram" },
  };
}

export const assign = (w: World, people: string[], opts: Partial<{ visitType: "new_iro" | "follow_up"; presetIroId: string; both: boolean; clientKey: string }> = {}) =>
  createAssignment({
    clientKey: opts.clientKey ?? crypto.randomUUID(), visitType: opts.visitType ?? "new_iro", presetIroId: opts.presetIroId ?? null,
    members: people.map((id) => ({ id, channels: id === w.jaeffer ? [] : opts.both ? ["whatsapp", "telegram"] : [id === w.temesgen.id ? "whatsapp" : "telegram"] })),
  }, w.admin);

let n = 0;
export const send = (p: Person, input: { text?: string; action?: string }, eventId = `sim-t${Date.now()}-${n++}`) => handleInbound({ channel: p.channel, eventId, from: p.from, ...input });

export async function lastOut(p: Person): Promise<{ body: string; buttons: { id: string; label: string }[] }> {
  const [m] = await sql`select body, payload from messages where member_id = ${p.id} and channel = ${p.channel} and direction = 'out' order by (select id from jobs where dedupe_key = 'msg:' || messages.id) desc limit 1`;
  return { body: m!.body, buttons: m!.payload.buttons ?? [] };
}
export async function tap(p: Person, label: string) {
  const { body, buttons } = await lastOut(p);
  const b = buttons.find((x) => x.label.startsWith(label));
  if (!b) throw new Error(`No button "${label}" in: ${body} [${buttons.map((x) => x.label)}]`);
  await send(p, { action: b.id, text: b.label });
}

export const NEW_IRO = (name: string, location: string, over: Record<string, string> = {}): Record<string, string> => ({
  iro_name: name, owner_name: "Ato Bekele", iro_location: location, points_and_clerks: "2 service points and 4 clerks", activities: "System setup and clerk training",
  training_result: "They can use it alone", afropay_in_use: "yes", transactions_count: "12", transactions_total: "8,500", peak_hours: "Morning", problems: "Internet is slow", support_rating: "Very cooperative", follow_up_needed: "no", rating: "4", ...over,
});
/** Answers for version 1 of the questions. Reports started before the change still use it. */
export const OLD_NEW_IRO = (name: string, location: string, over: Record<string, string> = {}): Record<string, string> => ({
  iro_name: name, iro_location: location, branch_type: "IRO", owner_name: "Ato Bekele", service_points: "2", clerks: "4", activities: "Installed Afropay and trained the clerks",
  people_trained: "4", training_topics: "Sending payments", training_result: "They can use it alone", transactions_made: "yes", transactions_count: "3", transactions_total: "1,500",
  owner_feedback: "Wants a second visit", problems: "Internet is slow", follow_up_needed: "no", ...over,
});

const currentKey = async (p: { id: string }) => (await sql`select current_key, step, current_submission_id from assignment_members where member_id = ${p.id} and status not in ('submitted','excused') order by created_at desc limit 1`)[0];

/** Answers every question in the chat until the summary, exactly like a person typing. */
export async function answerAll(p: Person, answers: Record<string, string>) {
  await tap(p, "Start").catch(() => {});
  for (let i = 0; i < 40; i++) {
    const s = await currentKey(p);
    if (s?.step !== "question") return;
    await send(p, { text: answers[s.current_key] ?? "I don't know" });
  }
  throw new Error("The questionnaire never ended");
}
export async function complete(p: Person, answers: Record<string, string>) {
  await answerAll(p, answers);
  await tap(p, "Submit");
  await tap(p, "No");
}

/** The internal form: same engine, no chat. */
export async function completeInternal(memberId: string, answers: Record<string, string>) {
  await sql.begin(async (tx) => {
    const [row] = await tx`select id from assignment_members where member_id = ${memberId} order by created_at desc limit 1`;
    const am = await q.lockMember(tx, row!.id);
    const ctx = await q.startSubmission(tx, am);
    while (am.step === "question") {
      const question = ctx.questions.find((x) => x.key === am.current_key)!;
      const parsed = parseAnswer(question, answers[question.key] ?? "I don't know");
      if (!parsed.ok) throw new Error(parsed.error);
      await q.saveAnswer(tx, ctx, question.key, parsed, "internal");
    }
    await q.submitSubmission(tx, ctx);
    await q.finishMember(tx, am);
  });
}
export const count = async (table: string, where = "true") => Number((await sql.unsafe(`select count(*) from ${table} where ${where}`))[0]!.count);
/** Switches both questionnaires to one version. */
export const useVersion = (v: number) => sql.begin(async (tx) => {
  await tx`update questionnaire_templates set is_active = false where is_active`;
  // The newest version up to v: the two visit types do not always change together.
  await tx`update questionnaire_templates t set is_active = true where version = (select max(version) from questionnaire_templates x where x.visit_type = t.visit_type and x.version <= ${v})`;
});
