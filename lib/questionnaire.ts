import { json, type Db, type Tx } from "./db";
import {
  clip, displayAnswer, fillPrompt, isVisible, missingRequired, nextQuestion, optionsOf, parseAnswer, previousQuestion,
  toMap, unknownAnswer, visibleQuestions, type Answer, type AnswerMap, type Parsed, type Question,
} from "./engine";
import { checkCompletion } from "./completion";
import { identifyIro, matchReported } from "./iro";
import { notify } from "./notify";
import { UserError, type AssignmentMember, type Channel, type OutMessage } from "./types";

/** Everything about one person's current submission. */
export type Context = {
  am: AssignmentMember;
  submissionId: string;
  seq: number;
  submitted: boolean;
  questions: Question[];
  answers: AnswerMap;
  presetIro: { id: string; name: string; location: string } | null;
};

/** Locks this person's questionnaire so two taps at once are handled one after the other. */
export async function lockMember(tx: Tx, amId: string): Promise<AssignmentMember> {
  const [am] = await tx<AssignmentMember[]>`select * from assignment_members where id = ${amId} for no key update`;
  if (!am) throw new UserError("This questionnaire no longer exists.");
  return am;
}

export async function loadContext(db: Db, am: AssignmentMember): Promise<Context | null> {
  if (!am.current_submission_id) return null;
  const [s] = await db<{ id: string; seq: number; template_id: string; submitted_at: Date | null; preset_iro_id: string | null; name: string; location: string }[]>`
    select s.id, s.seq, s.template_id, s.submitted_at, i.id as preset_iro_id, i.name, i.location
    from submissions s join assignment_members am on am.id = s.assignment_member_id join assignments a on a.id = am.assignment_id
    left join iros i on i.id = a.preset_iro_id where s.id = ${am.current_submission_id}`;
  if (!s) return null;
  const questions = await db<Question[]>`select key, position, kind, prompt, options, required, show_if from questions where template_id = ${s.template_id} order by position`;
  const answers = await db<Answer[]>`select question_key, raw, value, is_unknown from answers where submission_id = ${s.id}`;
  // The chosen IRO applies to the first location only.
  const presetIro = s.preset_iro_id && s.seq === 1 ? { id: s.preset_iro_id, name: s.name, location: s.location } : null;
  return { am, submissionId: s.id, seq: s.seq, submitted: !!s.submitted_at, questions, answers: toMap(answers), presetIro };
}

export async function startSubmission(tx: Tx, am: AssignmentMember): Promise<Context> {
  const [s] = await tx<{ id: string }[]>`
    insert into submissions (assignment_member_id, template_id, seq)
    select ${am.id}, t.id, (select count(*) + 1 from submissions where assignment_member_id = ${am.id})
    from assignments a join questionnaire_templates t on t.visit_type = a.visit_type and t.is_active where a.id = ${am.assignment_id}
    returning id`;
  if (!s) throw new Error("There is no active questionnaire for this visit type.");
  am.current_submission_id = s.id;
  await tx`update assignment_members set current_submission_id = ${s.id} where id = ${am.id}`;
  const ctx = (await loadContext(tx, am))!;
  await setStep(tx, am, "question", nextQuestion(ctx.questions, ctx.answers, !!ctx.presetIro)!.key);
  if (am.status !== "in_progress") await tx`update assignment_members set status = 'in_progress' where id = ${am.id}`;
  am.status = "in_progress";
  return ctx;
}

export async function setStep(tx: Tx, am: AssignmentMember, step: AssignmentMember["step"], key: string | null = null) {
  am.step = step;
  am.current_key = key;
  await tx`update assignment_members set step = ${step}, current_key = ${key} where id = ${am.id}`;
}

/** Saves one answer, removes answers that no longer apply, and moves to the next question or the summary. */
export async function saveAnswer(tx: Tx, ctx: Context, key: string, parsed: Extract<Parsed, { ok: true }>, channel: Channel) {
  if (ctx.submitted) throw new UserError("This report is already submitted.");
  await tx`insert into answers (submission_id, question_key, raw, value, is_unknown, channel)
    values (${ctx.submissionId}, ${key}, ${parsed.raw}, ${parsed.value === null ? null : json(parsed.value)}, ${parsed.unknown}, ${channel})
    on conflict (submission_id, question_key) do update set raw = excluded.raw, value = excluded.value, is_unknown = excluded.is_unknown,
      channel = excluded.channel, answered_at = now()`;
  ctx.answers.set(key, { question_key: key, raw: parsed.raw, value: parsed.value, is_unknown: parsed.unknown });
  for (const q of ctx.questions) {
    if (ctx.answers.has(q.key) && !isVisible(q, ctx.answers, !!ctx.presetIro)) {
      await tx`delete from answers where submission_id = ${ctx.submissionId} and question_key = ${q.key}`;
      ctx.answers.delete(q.key);
    }
  }
  const next = nextQuestion(ctx.questions, ctx.answers, !!ctx.presetIro);
  await setStep(tx, ctx.am, next ? "question" : "summary", next?.key ?? null);
}

export async function goBack(tx: Tx, ctx: Context) {
  const prev = ctx.am.current_key && previousQuestion(ctx.questions, ctx.answers, !!ctx.presetIro, ctx.am.current_key);
  if (prev) await setStep(tx, ctx.am, "question", prev.key);
}

export async function editNumber(tx: Tx, ctx: Context, n: number): Promise<boolean> {
  const q = visibleQuestions(ctx.questions, ctx.answers, !!ctx.presetIro)[n - 1];
  if (!q) return false;
  await setStep(tx, ctx.am, "question", q.key);
  return true;
}

export const parseFor = (q: Question, input: string | "dk"): Parsed => (input === "dk" ? unknownAnswer() : parseAnswer(q, input));

export async function submitSubmission(tx: Tx, ctx: Context) {
  if (ctx.submitted) return;
  const preset = !!ctx.presetIro;
  const next = nextQuestion(ctx.questions, ctx.answers, preset);
  if (next) throw new UserError("Some questions are not answered yet.");
  await tx`update submissions set submitted_at = now() where id = ${ctx.submissionId}`;
  ctx.submitted = true;
  await setStep(tx, ctx.am, "another");

  const [info] = await tx<{ full_name: string; assignment_id: string; pending: string[] | null; total: number }[]>`
    select t.full_name, am.assignment_id, (select count(*)::int from assignment_members x where x.assignment_id = am.assignment_id) as total,
      (select array_agg(t2.full_name order by t2.full_name) from assignment_members x join team_members t2 on t2.id = x.member_id
       where x.assignment_id = am.assignment_id and x.id <> am.id and x.status not in ('submitted', 'excused')) as pending
    from assignment_members am join team_members t on t.id = am.member_id where am.id = ${ctx.am.id}`;
  const missing = missingRequired(ctx.questions, ctx.answers, preset);
  for (const q of missing) {
    await tx`insert into submission_flags (submission_id, kind, question_key, detail) values (${ctx.submissionId}, 'missing', ${q.key}, ${"Not known: " + promptText(ctx, q, "")}) on conflict do nothing`;
  }
  const iro = await identifyIro(tx, ctx);
  const place = iro ?? displayValue(ctx, "iro_name") ?? "unknown location";
  await notify(tx, {
    kind: "submission", title: `${info!.full_name} submitted a report`, body: place,
    href: `/submissions/${ctx.submissionId}`, key: `submission:${ctx.submissionId}`,
  });
  if (missing.length) {
    await notify(tx, {
      kind: "missing_info", title: `${info!.full_name}'s report has missing information`, body: missing.map((q) => promptText(ctx, q, "")).join(" "),
      href: `/submissions/${ctx.submissionId}`, key: `missing:${ctx.submissionId}`,
    });
  }
  if (info!.pending?.length) {
    await notify(tx, {
      kind: "ready_for_ai", title: "Submissions are ready for AI generation", body: `You can generate reports now, or wait for ${info!.pending.join(", ")}.`,
      href: `/assignments/${info!.assignment_id}`, key: `ready_ai:${info!.assignment_id}`,
    });
    await notify(tx, {
      kind: "pending_members", title: `Still waiting for ${info!.pending.length} of ${info!.total}`, body: info!.pending.join(", "),
      href: `/assignments/${info!.assignment_id}`, key: `pending:${info!.assignment_id}`,
    });
  }
}

/** The person has no more locations to report. */
export async function finishMember(tx: Tx, am: AssignmentMember) {
  await setStep(tx, am, "done");
  am.status = "submitted";
  await tx`update assignment_members set status = 'submitted', submitted_at = now() where id = ${am.id}`;
  await tx`update team_members set conversation = null where id = ${am.member_id} and conversation->>'am' = ${am.id}`;
  await checkCompletion(tx, am.assignment_id);
}

export const displayValue = (ctx: Context, key: string) => {
  const a = ctx.answers.get(key);
  return a && !a.is_unknown ? String(a.value) : null;
};

function promptText(ctx: Context, q: Question, openProblems: string) {
  return fillPrompt(q.prompt, { iro: ctx.presetIro ? [ctx.presetIro.name, ctx.presetIro.location].filter(Boolean).join(", ") : undefined, openProblems });
}

export async function questionPrompt(db: Db, ctx: Context, q: Question): Promise<string> {
  let open = "";
  if (q.prompt.includes("{open_problems}")) {
    const matched = await matchReported(db, ctx);
    if (matched) open = (await openProblems(db, matched)) ?? "";
  }
  return promptText(ctx, q, open);
}

/** The latest problems reported at an IRO, unless a later follow-up said all were solved. */
export async function openProblems(db: Db, iroId: string): Promise<string | null> {
  const rows = await db<{ problems: string | null; solved: string | null }[]>`
    select (select value #>> '{}' from answers where submission_id = s.id and question_key = 'problems') as problems,
           (select value #>> '{}' from answers where submission_id = s.id and question_key = 'earlier_problems') as solved
    from submissions s where s.iro_id = ${iroId} and s.submitted_at is not null order by s.submitted_at desc limit 20`;
  for (const r of rows) {
    if (r.problems && !isNone(r.problems)) return r.problems;
    if (r.solved === "all") return null;
  }
  return null;
}
export const isNone = (s: string) => /^(no|none|nothing|n\/a|no problems?|no new problems?|የለም|ምንም)[.!\s]*$/i.test(s.trim());

// ---- Chat messages -----------------------------------------------------------------

export async function currentPrompt(db: Db, am: AssignmentMember, prefix = ""): Promise<OutMessage[]> {
  const ctx = await loadContext(db, am);
  const pre = prefix ? `${prefix}\n\n` : "";
  if (am.step === "done") return [{ text: `${pre}Your report is submitted. Thank you!` }];
  if (!ctx || am.step === "start") return [startMessage(am.id, `${pre}Please press Start when you are ready to answer.`)];
  const sid = ctx.submissionId;
  if (am.step === "another") {
    return [{ text: `${pre}Did you visit another location today?`, buttons: [{ id: `n:${sid}:yes`, label: "Yes" }, { id: `n:${sid}:no`, label: "No, I'm finished" }] }];
  }
  const visible = visibleQuestions(ctx.questions, ctx.answers, !!ctx.presetIro);
  if (am.step === "summary") {
    const lines = visible.map((q, i) => `${i + 1}. ${clip(promptText(ctx, q, ""), 70)}\n   ${clip(displayAnswer(q, ctx.answers.get(q.key)), 110)}`);
    return [
      { text: `${pre}Please check your answers:\n\n${lines.join("\n")}` },
      { text: "Is everything correct? Press Submit. To change an answer, send its number.", buttons: [{ id: `s:${sid}`, label: "Submit" }] },
    ];
  }
  const q = ctx.questions.find((x) => x.key === am.current_key)!;
  const index = visible.findIndex((x) => x.key === q.key);
  const buttons = optionsOf(q).map((o, i) => ({ id: `a:${sid}:${q.position}:${i}`, label: o.label }));
  buttons.push({ id: `a:${sid}:${q.position}:dk`, label: "I don't know" });
  if (index > 0) buttons.push({ id: `a:${sid}:${q.position}:back`, label: "Back" });
  return [{ text: `${pre}${await questionPrompt(db, ctx, q)}`, buttons }];
}

export const startMessage = (amId: string, text: string, label = "Start"): OutMessage => ({ text, buttons: [{ id: `go:${amId}`, label }] });
