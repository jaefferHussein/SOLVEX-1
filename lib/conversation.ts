import crypto from "node:crypto";
import { json, sql, type Tx } from "./db";
import { ENGLISH_ONLY, notEnglish, optionsOf } from "./engine";
import { connectManager } from "./manager";
import { queueMessage } from "./messages";
import { notify } from "./notify";
import {
  currentPrompt, editNumber, finishMember, goBack, loadContext, lockMember, parseFor, saveAnswer, startSubmission, submitSubmission,
} from "./questionnaire";
import { UserError, type AssignmentMember, type OutMessage } from "./types";
import type { Inbound } from "./channels/types";

type Conversation = { am?: string; clarification?: string } | null;
type Member = { id: string; full_name: string; is_active: boolean; conversation: Conversation };

export const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

/** Handles one incoming chat message or button tap, whichever provider it came from. */
export async function handleInbound(msg: Inbound): Promise<void> {
  await sql.begin(async (tx) => {
    const fresh = await tx`insert into inbound_events (channel, event_id) values (${msg.channel}, ${msg.eventId}) on conflict do nothing returning 1`;
    if (!fresh.length) return; // the provider delivered the same event again

    if (msg.channel === "telegram" && msg.text?.startsWith("/start ")) {
      await linkTelegram(tx, msg);
      return;
    }
    const [member] = await tx<Member[]>`
      select id, full_name, is_active, conversation from team_members
      where ${msg.channel === "whatsapp" ? tx`whatsapp_number = ${msg.from}` : tx`telegram_chat_id = ${msg.from}`} for no key update`;
    if (!member) return; // unknown sender: say nothing and store nothing about them

    await tx`insert into messages (member_id, channel, direction, body, provider_message_id, status, simulated)
      values (${member.id}, ${msg.channel}, 'in', ${msg.text ?? (msg.action ? "[button]" : "[not text]")}, ${msg.eventId}, 'received', ${msg.eventId.startsWith("sim-")})`;
    if (!member.is_active) return;

    const { replies, amId } = await route(tx, member, msg);
    for (const out of replies) await queueMessage(tx, { memberId: member.id, amId, channel: msg.channel, out });
  });
}

type Result = { replies: OutMessage[]; amId?: string };

async function route(tx: Tx, member: Member, msg: Inbound): Promise<Result> {
  const [verb, id = "", a = "", b = ""] = (msg.action ?? "").split(":");
  if (verb === "c") {
    await tx`update team_members set conversation = ${json({ clarification: id })} where id = ${member.id}`;
    const [c] = await tx<{ question: string }[]>`${ownClarification(tx, member.id, id)}`;
    return { replies: [{ text: c ? `Question from the office:\n\n${c.question}\n\nPlease type your answer.` : "That question is already answered. Thank you!" }] };
  }
  if (!msg.action && member.conversation?.clarification) return answerClarification(tx, member, msg);

  let amId: string | undefined;
  if (verb === "go") amId = id;
  else if (verb === "a" || verb === "s" || verb === "n") {
    const [s] = await tx<{ assignment_member_id: string }[]>`select assignment_member_id from submissions where id = ${uuid(id)}`;
    amId = s?.assignment_member_id;
  } else amId = member.conversation?.am;
  // A person can only ever reach their own questionnaires.
  const [own] = await tx<{ id: string }[]>`
    select id from assignment_members where member_id = ${member.id} and status not in ('submitted', 'excused') and channels && array[${msg.channel}]::channel[]
    order by (id = ${uuid(amId ?? "")}) desc, created_at desc limit 1`;
  if (!own) return { replies: [{ text: `Hello ${firstName(member)}. You have no open questionnaire right now. Thank you!` }] };

  const am = await lockMember(tx, own.id);
  if (am.status === "submitted" || am.status === "excused") return { replies: [{ text: "This questionnaire is closed. Thank you!" }] };
  await tx`update team_members set conversation = ${json({ am: am.id })} where id = ${member.id}`;
  if (am.id !== amId || verb === "go" || am.step === "start") {
    // Starting, resuming, or an old button: show where this person is now.
    if (am.step === "start") await startSubmission(tx, am);
    return { replies: await currentPrompt(tx, am), amId: am.id };
  }
  return { replies: await advance(tx, member, am, msg, { verb: verb!, id, a, b }), amId: am.id };
}

async function advance(tx: Tx, member: Member, am: AssignmentMember, msg: Inbound, act: { verb: string; id: string; a: string; b: string }): Promise<OutMessage[]> {
  const ctx = (await loadContext(tx, am))!;
  const stale = () => currentPrompt(tx, am, "That button is from an earlier question.");
  if (msg.action && act.id !== ctx.submissionId) return stale();
  const text = msg.text?.trim() ?? "";
  try {
    if (am.step === "question") {
      const q = ctx.questions.find((x) => x.key === am.current_key)!;
      let input: string;
      if (msg.action) {
        if (act.verb !== "a" || Number(act.a) !== q.position) return stale();
        if (act.b === "back") {
          await goBack(tx, ctx);
          return currentPrompt(tx, am);
        }
        input = act.b === "dk" ? "dk" : (optionsOf(q)[Number(act.b)]?.label ?? "");
      } else {
        if (msg.text === undefined) return currentPrompt(tx, am, "I can only read text. Please type your answer.");
        if (/^back$/i.test(text)) {
          await goBack(tx, ctx);
          return currentPrompt(tx, am);
        }
        input = text === "dk" ? "I don't know" : text;
      }
      const parsed = parseFor(q, input);
      if (!parsed.ok) return currentPrompt(tx, am, parsed.error);
      await saveAnswer(tx, ctx, q.key, parsed, msg.channel);
      return currentPrompt(tx, am);
    }
    if (am.step === "summary") {
      if (act.verb === "s" || /^submit$/i.test(text)) {
        await submitSubmission(tx, ctx);
        return currentPrompt(tx, am, "Your report is saved. Thank you!");
      }
      if (!msg.action && /^\d{1,2}$/.test(text) && (await editNumber(tx, ctx, Number(text)))) return currentPrompt(tx, am);
      return msg.action ? stale() : currentPrompt(tx, am, "Please press Submit, or send the number of the answer you want to change.");
    }
    if (am.step === "another") {
      const answer = act.verb === "n" ? act.a : /^(yes|y)$/i.test(text) ? "yes" : /^(no|n|finished|no, i'm finished)$/i.test(text) ? "no" : "";
      if (answer === "yes") {
        await startSubmission(tx, am);
        return currentPrompt(tx, am, "Now tell me about the next location.");
      }
      if (answer === "no") {
        await finishMember(tx, am);
        return [{ text: `Thank you, ${firstName(member)}. Everything is submitted.` }];
      }
      return msg.action ? stale() : currentPrompt(tx, am, "Please answer Yes or No.");
    }
  } catch (e) {
    if (e instanceof UserError) return currentPrompt(tx, am, e.message);
    throw e;
  }
  return currentPrompt(tx, am);
}

const ownClarification = (tx: Tx, memberId: string, id: string) => tx`
  select c.id, c.question, c.submission_id from clarifications c join submissions s on s.id = c.submission_id join assignment_members am on am.id = s.assignment_member_id
  where c.id = ${uuid(id)} and am.member_id = ${memberId} and c.replied_at is null`;

async function answerClarification(tx: Tx, member: Member, msg: Inbound): Promise<Result> {
  const [c] = (await ownClarification(tx, member.id, member.conversation!.clarification!)) as unknown as { id: string; question: string; submission_id: string }[];
  if (c && !msg.text?.trim()) return { replies: [{ text: "I can only read text. Please type your answer." }] };
  if (c && notEnglish(msg.text!)) return { replies: [{ text: ENGLISH_ONLY }] };
  const [open] = await tx<{ id: string }[]>`select id from assignment_members where member_id = ${member.id} and status in ('sent', 'in_progress') order by created_at desc limit 1`;
  await tx`update team_members set conversation = ${open ? json({ am: open.id }) : null} where id = ${member.id}`;
  if (!c) return { replies: [{ text: "That question is already answered. Thank you!" }] };
  await tx`update clarifications set reply = ${msg.text!.trim().slice(0, 3000)}, replied_at = now() where id = ${c.id}`;
  await notify(tx, { kind: "clarification", title: `${member.full_name} answered your question`, body: msg.text!.trim().slice(0, 200), href: `/submissions/${c.submission_id}`, key: `clarification:${c.id}` });
  return { replies: [{ text: "Thank you. Your answer was added to the report.", ...(open ? { buttons: [{ id: `go:${open.id}`, label: "Continue" }] } : {}) }] };
}

async function linkTelegram(tx: Tx, msg: Inbound) {
  const token = msg.text!.slice(7).trim();
  const [t] = await tx<{ member_id: string }[]>`
    update telegram_link_tokens set used_at = now() where token_hash = ${hashToken(token)} and used_at is null and expires_at > now() returning member_id`;
  if (!t) {
    await connectManager(tx, token, { chatId: msg.from, username: msg.username });
    return;
  }
  // One Telegram account belongs to one person; the newest invitation wins.
  await tx`update team_members set telegram_chat_id = null, telegram_username = null, telegram_linked_at = null where telegram_chat_id = ${msg.from} and id <> ${t.member_id}`;
  const [m] = await tx<{ full_name: string }[]>`
    update team_members set telegram_chat_id = ${msg.from}, telegram_username = ${msg.username ?? null}, telegram_linked_at = now(),
      preferred_channel = coalesce(preferred_channel, 'telegram') where id = ${t.member_id} returning full_name`;
  await queueMessage(tx, { memberId: t.member_id, channel: "telegram", out: { text: `Hello ${m!.full_name.split(" ")[0]}! Telegram is connected. You will receive your field report questions here.` } });
}

const firstName = (m: Member) => m.full_name.split(" ")[0];
const uuid = (s: string) => (/^[0-9a-f-]{36}$/i.test(s) ? s : "00000000-0000-0000-0000-000000000000");
