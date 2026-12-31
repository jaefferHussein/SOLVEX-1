import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { generateEarly } from "@/app/actions";
import { AnswerList, ClarificationBox, IroResolver, ReportEditor } from "@/components/review";
import { DeleteReports } from "@/components/delete-reports";
import { ActionButton } from "@/components/client";
import { Empty, Note, PageHead, ReportBadge, Simulated } from "@/components/ui";
import { sql } from "@/lib/db";
import { displayAnswer, fillPrompt, visibleQuestions } from "@/lib/engine";
import { effectiveAnswers, getReport, loadSubmission } from "@/lib/report";
import { dateTime, longDate } from "@/lib/time";
import { VISIT_LABEL, type ReportStatus } from "@/lib/types";
export const metadata: Metadata = { title: "Review report" };

const SOURCE: Record<string, string> = { ai: "Written by AI", ai_simulated: "Written from the answers", edit: "Edited", iro_update: "IRO details updated" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = /^[0-9a-f-]{36}$/.test(id) ? await loadSubmission(sql, id) : null;
  if (!s) notFound();
  const [[meta], [rep], flags, iros] = await Promise.all([
    sql<{ submitted_at: Date | null; match_status: string; match_note: string | null; match_candidates: { id: string; name: string; location: string; score: number }[]; iro_id: string | null; internal: boolean; others: string[] | null }[]>`
      select s.submitted_at, s.match_status, s.match_note, s.match_candidates, s.iro_id, 'internal' = any(am.channels) as internal,
        (select array_agg(t.full_name) from submissions o join assignment_members oam on oam.id = o.assignment_member_id join team_members t on t.id = oam.member_id
         where o.field_visit_id = s.field_visit_id and o.id <> s.id and oam.member_id <> am.member_id and o.submitted_at is not null) as others
      from submissions s join assignment_members am on am.id = s.assignment_member_id where s.id = ${id}`,
    sql<{ id: string }[]>`select id from reports where submission_id = ${id}`,
    sql<{ id: string; kind: string; detail: string }[]>`select id, kind, detail from submission_flags where submission_id = ${id} and resolved_at is null order by kind, created_at`,
    sql<{ id: string; name: string; location: string }[]>`select id, name, location from iros where merged_into is null order by name`,
  ]);
  if (!meta!.submitted_at) return <><PageHead title={`${s.full_name}, ${longDate(s.date)}`} /><Empty title="This report is not submitted yet" /></>;
  const r = rep ? await getReport(sql, rep.id) : undefined;
  const [versions, deliveries] = r ? await Promise.all([
    sql<{ version: number; source: string; created_at: Date }[]>`select version, source, created_at from report_versions where report_id = ${r.id} order by version desc`,
    sql<{ id: string; recipient_name: string; recipient: string; channel: string; version: number; status: string; simulated: boolean; error: string | null; created_at: Date }[]>`select * from report_deliveries where report_id = ${r.id} order by created_at desc`,
  ]) : [[], []];
  const answers = effectiveAnswers(s), originals = new Map(s.original.map((a) => [a.question_key, a]));
  const corrected = new Set(s.corrections.map((c) => c.question_key));
  const list = visibleQuestions(s.questions, answers, s.preset).map((q) => ({
    key: q.key, kind: q.kind, prompt: fillPrompt(q.prompt, { iro: "the planned IRO" }), options: q.options, original: displayAnswer(q, originals.get(q.key)), value: displayAnswer(q, answers.get(q.key)), corrected: corrected.has(q.key),
  }));
  const settled = ["matched", "confirmed"].includes(meta!.match_status);
  const val = (k: string) => { const a = originals.get(k); return a && !a.is_unknown ? String(a.value) : ""; };
  return (
    <>
      <PageHead title={`${s.full_name}: ${s.iro_name ?? (val("iro_name") || "Unknown location")}`} back={{ href: `/assignments/${s.assignment_id}/review`, label: "All reports of this assignment" }}
        sub={<span className="flex flex-wrap items-center gap-3">{VISIT_LABEL[s.visit_type]}, {longDate(s.date)}{r && <ReportBadge status={r.status as ReportStatus} />}{meta!.iro_id && <Link className="link" href={`/iros/${meta!.iro_id}`}>View IRO</Link>}</span>} />
      <div className="mb-6 space-y-3 empty:hidden">
        {!settled && <IroResolver key={meta!.match_status + meta!.iro_id} submissionId={id} note={meta!.match_note} current={meta!.iro_id} candidates={meta!.match_candidates} iros={[...iros]}
          reported={{ name: s.iro_name ?? val("iro_name"), location: s.iro_location ?? val("iro_location"), branch_type: (s.iro_type ?? val("branch_type")) || null }} />}
        {settled && meta!.match_note && <Note>{meta!.match_note}</Note>}
        {flags.map((f) => <Note key={f.id}><b>{f.kind === "missing" ? "Missing information." : "Contradiction."}</b> {f.detail}</Note>)}
        {r?.warnings?.map((w) => <Note key={w}>{w}</Note>)}
        {meta!.others?.length ? <p className="text-muted">{meta!.others.join(", ")} also reported this location on the same day, in a separate report.</p> : null}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
        <section aria-label="Report">
          {!r ? <Empty title="The report is not written yet"><p className="mb-4">It is written when everyone has submitted, or you can start now.</p><ActionButton className="btn btn-primary" action={generateEarly.bind(null, id)}>Generate report now</ActionButton></Empty>
            : <ReportEditor key={`${r.id}:${r.current_version}:${r.status}`} report={{ id: r.id, status: r.status as ReportStatus, version: r.current_version, error: r.error, hasPdf: !!r.pdf_path }} content={r.content} settled={settled} edited={versions.some((v) => v.source === "edit")} />}
          {r && <div className="mt-4"><DeleteReports ids={[r.id]} names={[`${s.iro_name ?? (val("iro_name") || "Unknown location")}, ${s.full_name}, ${longDate(s.date)}`]} goTo="/reports" label="Delete report" /></div>}
          {versions.length > 0 && (
            <details className="mt-4"><summary className="link w-fit">History ({versions.length} version{versions.length === 1 ? "" : "s"})</summary>
              <ul className="mt-2 space-y-1">{versions.map((v) => <li key={v.version}>Version {v.version}: {SOURCE[v.source]}, {dateTime(v.created_at)}{r?.approved_version === v.version && <b> (approved{r.approved_at ? ` ${dateTime(r.approved_at)}` : ""})</b>}</li>)}</ul>
            </details>
          )}
          {deliveries.length > 0 && (
            <div className="mt-6"><h2 className="mb-2">Sent to manager</h2>
              <ul className="space-y-1">{deliveries.map((d) => <li key={d.id} className="flex flex-wrap items-center gap-2">{d.recipient_name}, {d.channel === "telegram" ? "Telegram" : d.recipient}, version {d.version}, {dateTime(d.created_at)}: <b className={d.status === "failed" ? "text-bad" : ""}>{d.status}</b> {d.simulated && <Simulated />} {d.error}</li>)}</ul>
            </div>
          )}
        </section>
        <section aria-label="Original answers" className="space-y-6">
          <AnswerList submissionId={id} answers={list} />
          <ClarificationBox submissionId={id} own={meta!.internal} name={s.full_name} items={s.clarifications.map((c) => ({ id: c.id, question: c.question, reply: c.reply }))} />
        </section>
      </div>
    </>
  );
}
