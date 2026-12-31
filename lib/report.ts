import { z } from "zod";
import { json, sql, type Db, type Tx } from "./db";
import { displayAnswer, pointsAndClerks, toMap, visibleQuestions, type Answer, type Question } from "./engine";
import { NARRATED, writeNarrative, type Source } from "./ai";
import { notify } from "./notify";
import { isNone } from "./questionnaire";
import type { SectionKey, Sections } from "./sections";
import { longDate } from "./time";
import { setupOnly } from "./writer";
import { BRANCH_LABEL, UserError, VISIT_LABEL, type VisitType } from "./types";

export const NOT_PROVIDED = "Not provided";

const text = z.string().trim().max(6000);
export const SectionsSchema = z.object({
  summary: text.min(1, "The summary cannot be empty."), outlet: text, activities: text, training: text, transactions: text, owner_feedback: text, problems: text, follow_up: text, rating: text,
});
export type ReportContent = {
  date: string; visitType: string; iroName: string; location: string; branchType: string;
  /** For the administrator only. The manager sees a report from the whole team. */
  preparedBy: string;
  /** Reports written before the rating question have no rating. */
  sections: Omit<Sections, "rating"> & { rating?: string };
};

export type SubmissionData = {
  id: string; assignment_id: string; date: string; visit_type: VisitType; full_name: string; preset: boolean;
  iro_name: string | null; iro_location: string | null; iro_type: string | null;
  questions: Question[]; original: Answer[]; corrections: { question_key: string; value: unknown }[];
  clarifications: { id: string; question: string; reply: string | null; asked_at: Date; replied_at: Date | null }[];
};

export async function loadSubmission(db: Db, id: string): Promise<SubmissionData | null> {
  const [s] = await db<(Omit<SubmissionData, "questions" | "original" | "corrections" | "clarifications"> & { template_id: string })[]>`
    select s.id, a.id as assignment_id, a.assignment_date as date, a.visit_type, t.full_name, s.template_id,
      (a.preset_iro_id is not null and s.seq = 1) as preset, i.name as iro_name, i.location as iro_location, i.branch_type as iro_type
    from submissions s join assignment_members am on am.id = s.assignment_member_id join assignments a on a.id = am.assignment_id
    join team_members t on t.id = am.member_id left join iros i on i.id = s.iro_id where s.id = ${id}`;
  if (!s) return null;
  const [questions, original, corrections, clarifications] = await Promise.all([
    db<Question[]>`select key, position, kind, prompt, options, required, show_if from questions where template_id = ${s.template_id} order by position`,
    db<Answer[]>`select question_key, raw, value, is_unknown from answers where submission_id = ${id}`,
    db<{ question_key: string; value: unknown }[]>`select distinct on (question_key) question_key, value from answer_corrections where submission_id = ${id} order by question_key, created_at desc`,
    db<SubmissionData["clarifications"]>`select id, question, reply, asked_at, replied_at from clarifications where submission_id = ${id} order by asked_at`,
  ]);
  return { ...s, questions: [...questions], original: [...original], corrections: [...corrections], clarifications: [...clarifications] };
}

/** Original answers with the administrator's corrections applied on top. The originals stay untouched. */
export function effectiveAnswers(s: SubmissionData) {
  const map = toMap(s.original);
  for (const c of s.corrections) map.set(c.question_key, { question_key: c.question_key, raw: String(c.value), value: c.value, is_unknown: c.value === null });
  return map;
}

/** Two table rows when both numbers are clear, otherwise the answer as typed. */
function outletCounts(answer: string | null, asked: boolean) {
  if (!asked) return [];
  const n = pointsAndClerks(answer);
  return n ? [`Service points: ${n.points}`, `Clerks: ${n.clerks}`] : [`Service points and clerks: ${answer?.replace(/\s*\n\s*/g, ", ") ?? NOT_PROVIDED}`];
}

const ASKED_FOR: Record<keyof Source, string[]> = {
  activities: ["activities", "support_given"], training: ["people_trained", "training_topics", "training_result", "understanding"],
  owner_feedback: ["owner_feedback", "support_rating"], problems: ["problems"], follow_up: ["follow_up_needed"],
};

/** Facts are copied from the stored answers by code. */
export function buildFacts(s: SubmissionData) {
  const answers = effectiveAnswers(s);
  const get = (key: string) => {
    const q = s.questions.find((x) => x.key === key);
    const a = answers.get(key);
    return q && a && !a.is_unknown ? displayAnswer(q, a) : null;
  };
  // A one-word rating means nothing without its topic.
  const withLabel = (label: string, v: string | null) => v && `${label}: ${v}`;
  const or = (v: string | null) => v ?? NOT_PROVIDED;
  const iroName = s.iro_name ?? get("iro_name") ?? NOT_PROVIDED;
  const location = (s.iro_name ? s.iro_location : get("iro_location")) || NOT_PROVIDED;
  const branchType = BRANCH_LABEL[s.iro_type ?? ""] ?? or(get("branch_type"));
  const count = get("transactions_count"), total = get("transactions_total");
  const made = answers.get("transactions_made")?.value;
  const asked = (...keys: string[]) => s.questions.some((q) => keys.includes(q.key));
  const inUse = answers.get("afropay_in_use")?.value;
  const usage = [
    asked("afropay_in_use") && `Processing transactions with Afropay: ${inUse === true ? "Yes" : inUse === false ? "No" : NOT_PROVIDED}`,
    asked("afropay_in_use") && inUse === true && asked("transactions_count") && `Transactions completed: ${or(count)}`,
    asked("afropay_in_use") && inUse === true && asked("transactions_total") && `Total value: ${total ? `${total} birr` : NOT_PROVIDED}`,
    asked("peak_hours") && `Peak hours: ${or(get("peak_hours"))}`,
    asked("afropay_usage") && `How effectively they use Afropay: ${or(get("afropay_usage"))}`,
  ].filter(Boolean).join("\n");
  const transactions =
    !asked("transactions_made") ? usage
    : made === false ? "No transactions were made."
    : made === true ? `Number of transactions: ${or(count)}\nTotal amount: ${total ? `${total} birr` : NOT_PROVIDED}`
    : NOT_PROVIDED;
  const problems = answers.get("has_problems")?.value === false ? "None" : get("problems");
  const support = get("support_given");
  const noTraining = setupOnly(answers.get("activities")?.value);
  const rating = asked("rating") ? (answers.get("rating")?.value ? `${answers.get("rating")!.value} out of 5` : NOT_PROVIDED) : "";
  const earlier = get("earlier_problems");
  const followUpNeeded = answers.get("follow_up_needed")?.value;
  const source: Source = {
    activities: [["Activities", get("activities")], ["Support, retraining or other activities given", support]],
    training: [["People trained", get("people_trained")], ["Topics", get("training_topics")], ["Result", noTraining ? "There was no training on this visit." : get("training_result")], ["Understanding of the system", withLabel("Understanding of the system", get("understanding"))]],
    owner_feedback: [["Feedback from the owner or responsible person", get("owner_feedback")], ["Support from the clerks and the owner", withLabel("Cooperation", get("support_rating"))]],
    problems: [["Problems found", problems && isNone(problems) ? "No problems or challenges were reported." : problems], ["Earlier problems", earlier]],
    follow_up: [["Decision", followUpNeeded === undefined || followUpNeeded === null ? null : followUpNeeded ? "A follow-up visit is needed." : "No follow-up is needed."], ["Details", get("follow_up_detail")]],
  };
  return {
    header: { date: s.date, visitType: VISIT_LABEL[s.visit_type], iroName, location, branchType, preparedBy: s.full_name },
    outlet: [
      (asked("branch_type") || s.iro_type) && `Type: ${branchType}`,
      `${s.visit_type === "new_iro" || !asked("earlier_problems") ? "Owner" : "Person met"}: ${or(get("owner_name"))}`,
      ...outletCounts(get("points_and_clerks"), asked("points_and_clerks")),
      asked("service_points") && `Service points: ${or(get("service_points"))}`, asked("clerks") && `Clerks: ${or(get("clerks"))}`,
    ].filter(Boolean).join("\n"),
    transactions, rating, source, answers: Object.fromEntries(s.questions.map((q) => [q.key, get(q.key)])),
    notAsked: NARRATED.filter((k) => !asked(...ASKED_FOR[k])),
    clarifications: s.clarifications.filter((c) => c.reply).map((c) => ({ question: c.question, reply: c.reply! })),
  };
}

/** Numbers in the AI text that appear nowhere in the answers: shown to the reviewer as a warning. */
export function unsupportedNumbers(textOut: string, evidence: string): string[] {
  const digits = (t: string) => (t.replace(/(\d),(?=\d{3})/g, "$1").match(/\d+(\.\d+)?/g) ?? []).map(Number);
  const known = new Set(digits(evidence));
  return [...new Set(digits(textOut).filter((n) => !known.has(n)))].map(String);
}

export async function generateReport(reportId: string) {
  const [r] = await sql<{ submission_id: string; current_version: number; status: string }[]>`select submission_id, current_version, status from reports where id = ${reportId}`;
  if (!r || r.status !== "generating") return;
  const s = (await loadSubmission(sql, r.submission_id))!;
  const f = buildFacts(s);
  const { narrative, byAi } = await writeNarrative({ ...f.header, date: longDate(f.header.date), transactions: f.transactions, rating: f.rating, source: f.source, answers: f.answers, clarifications: f.clarifications });
  const content: ReportContent = { ...f.header, sections: { ...narrative, outlet: f.outlet, transactions: f.transactions, rating: f.rating } };
  // A topic that this questionnaire does not cover is left out, unless a clarification filled it.
  for (const k of f.notAsked) if (content.sections[k] === NOT_PROVIDED) content.sections[k] = "";
  const evidence = JSON.stringify([f, longDate(s.date), s.original.map((a) => a.raw)]);
  const odd = unsupportedNumbers(Object.values(narrative).join(" "), evidence);
  const warnings = odd.length ? [`The report says ${odd.join(", ")}, which is not in the original answers. Please check it.`] : [];
  await sql.begin(async (tx) => {
    const added = await addVersion(tx, reportId, content, byAi ? "ai" : "ai_simulated", null, warnings, "generating");
    if (!added) return;
    await notify(tx, { kind: "report_ready", title: `${s.full_name}'s report is ready for review`, body: content.iroName, href: `/reports/${reportId}`, key: `report:${reportId}` });
    await notifyAwaiting(tx, s.assignment_id);
  });
}

export async function addVersion(
  tx: Tx, reportId: string, content: ReportContent, source: "ai" | "ai_simulated" | "edit" | "iro_update", by: string | null, warnings: string[] = [], onlyIf?: string,
): Promise<boolean> {
  const [r] = await tx<{ current_version: number; status: string }[]>`select current_version, status from reports where id = ${reportId} for no key update`;
  if (!r || (onlyIf && r.status !== onlyIf)) return false;
  const version = r.current_version + 1;
  await tx`insert into report_versions (report_id, version, source, content, warnings, created_by) values (${reportId}, ${version}, ${source}, ${json(content)}, ${json(warnings)}, ${by})`;
  // Any change removes the approval: only the exact text that was approved may be sent.
  await tx`update reports set current_version = ${version}, status = 'ready', approved_version = null, approved_by = null, approved_at = null, pdf_path = null, error = null where id = ${reportId}`;
  return true;
}

export async function reportFailed(reportId: string, error: string) {
  await sql.begin(async (tx) => {
    const [r] = await tx<{ full_name: string }[]>`
      update reports r set status = 'generation_failed', error = ${error} from submissions s, assignment_members am, team_members t
      where r.id = ${reportId} and r.status = 'generating' and s.id = r.submission_id and am.id = s.assignment_member_id and t.id = am.member_id returning t.full_name`;
    if (r) await notify(tx, { kind: "report_failed", title: `The report for ${r.full_name} could not be generated`, body: "The answers are safe. Open the report to try again.", href: `/reports/${reportId}`, key: `report:${reportId}` });
  });
}

export async function notifyAwaiting(tx: Tx, assignmentId: string) {
  const [c] = await tx<{ waiting: number; writing: number }[]>`
    select count(*) filter (where r.status = 'ready')::int as waiting, count(*) filter (where r.status = 'generating')::int as writing
    from reports r join submissions s on s.id = r.submission_id join assignment_members am on am.id = s.assignment_member_id where am.assignment_id = ${assignmentId}`;
  const key = `approval:${assignmentId}`;
  if (c!.waiting && !c!.writing) {
    await notify(tx, { kind: "awaiting_approval", title: `${c!.waiting} report${c!.waiting === 1 ? "" : "s"} waiting for your approval`, href: `/assignments/${assignmentId}/review`, key });
  } else if (!c!.waiting) {
    await tx`update notifications set read_at = now() where dedupe_key = ${key} and read_at is null`;
  }
}

/** A sent report needs nothing more, so its reminders go. Those of the visit go with its last report. */
export async function clearReminders(tx: Tx, reportId: string) {
  const [r] = await tx<{ submission_id: string; assignment_id: string; open: boolean }[]>`
    select s.id as submission_id, am.assignment_id, a.completed_at is null or exists (select 1 from reports x join submissions xs on xs.id = x.submission_id join assignment_members xm on xm.id = xs.assignment_member_id
      where xm.assignment_id = a.id and x.status <> 'sent') as open
    from reports r join submissions s on s.id = r.submission_id join assignment_members am on am.id = s.assignment_member_id join assignments a on a.id = am.assignment_id where r.id = ${reportId}`;
  if (!r) return;
  await tx`update notifications set read_at = now(), updated_at = now() where read_at is null
    and (href in (${`/submissions/${r.submission_id}`}, ${`/reports/${reportId}`}) or (${!r.open}::boolean and href like ${`/assignments/${r.assignment_id}%`}))`;
}

/** After an IRO is confirmed, corrected or merged, unsent reports take over the right name and location. */
export async function refreshHeaders(tx: Tx, iroId: string, by: string) {
  const rows = await tx<{ id: string; submission_id: string; content: ReportContent }[]>`
    select r.id, r.submission_id, v.content from reports r join submissions s on s.id = r.submission_id
    join report_versions v on v.report_id = r.id and v.version = r.current_version where s.iro_id = ${iroId} and r.status in ('ready', 'approved', 'sending_failed')`;
  for (const r of rows) {
    const { iroName, location, branchType } = buildFacts((await loadSubmission(tx, r.submission_id))!).header;
    const c = r.content;
    if (c.iroName === iroName && c.location === location && c.branchType === branchType) continue;
    const sections = { ...c.sections };
    for (const k of Object.keys(sections) as SectionKey[]) {
      if (c.iroName !== NOT_PROVIDED && sections[k]) sections[k] = sections[k]!.replaceAll(c.iroName, iroName);
    }
    sections.outlet = sections.outlet.replace(`Type: ${c.branchType}`, `Type: ${branchType}`);
    await addVersion(tx, r.id, { ...c, iroName, location, branchType, sections }, "iro_update", by);
  }
}

export type ReportRow = {
  id: string; submission_id: string; status: string; current_version: number; approved_version: number | null; approved_at: Date | null; pdf_path: string | null;
  sent_at: Date | null; error: string | null; match_status: string; assignment_id: string; content: ReportContent | null; warnings: string[] | null; source: string | null;
};

export async function getReport(db: Db, id: string): Promise<ReportRow | undefined> {
  const [r] = await db<ReportRow[]>`
    select r.*, s.match_status, am.assignment_id, v.content, v.warnings, v.source from reports r join submissions s on s.id = r.submission_id
    join assignment_members am on am.id = s.assignment_member_id left join report_versions v on v.report_id = r.id and v.version = r.current_version where r.id = ${id}`;
  return r;
}

export function fileName(c: ReportContent): string {
  const part = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${c.date}_${part(c.iroName)}.pdf`;
}

export function assertApprovable(r: ReportRow | undefined): asserts r is ReportRow & { content: ReportContent } {
  if (!r?.content) throw new UserError("This report is not generated yet.");
  if (r.status === "approved" || r.status === "sent") throw new UserError("This report is already approved.");
  if (r.status !== "ready") throw new UserError("This report is not ready to approve.");
  if (!["matched", "confirmed"].includes(r.match_status)) throw new UserError("Please confirm which IRO was visited before you approve this report.");
}
