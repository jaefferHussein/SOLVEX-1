"use client";
import { useId, useState } from "react";
import Link from "next/link";
import { approve, askClarification, correctAnswer, editReport, regenerate, resolveSubmissionIro, saveIro } from "@/app/actions";
import type { ReportContent, SectionKey } from "@/lib/report";
import type { ReportStatus } from "@/lib/types";
import { ActionButton, useAction } from "./client";
import { IroFields, type IroValues } from "./iro-form";
import { Note, Simulated } from "./ui";

const TITLES: [SectionKey, string][] = [
  ["summary", "Summary"], ["outlet", "Outlet details"], ["activities", "Activities completed"], ["training", "Training results"],
  ["transactions", "Transactions"], ["owner_feedback", "Owner feedback"], ["problems", "Problems found"], ["follow_up", "Follow-up needed"],
];

export function ReportEditor({ report, content, settled, simulated, edited }: {
  report: { id: string; status: ReportStatus; version: number; error: string | null; hasPdf: boolean }; content: ReportContent | null; settled: boolean; simulated: boolean; edited: boolean;
}) {
  const [draft, setDraft] = useState<Record<SectionKey, string> | null>(null);
  const { pending, run } = useAction();
  const base = useId();
  if (report.status === "generating") return <div className="panel p-6" aria-busy="true"><p className="font-semibold">The report is being written…</p><p className="text-muted">This page updates by itself.</p></div>;
  if (report.status === "generation_failed") {
    return <Note tone="bad"><p className="font-semibold">The report could not be written.</p><p>The answers are safe. {report.error}</p><div className="mt-3"><ActionButton action={regenerate.bind(null, report.id)}>Try again</ActionButton></div></Note>;
  }
  if (!content) return null;
  const pdf = `/api/reports/${report.id}/pdf`;
  const approved = report.hasPdf;
  return (
    <div className="panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
        <h2 className="mr-auto">Report</h2>
        {simulated && <Simulated />}
        <a className="btn btn-small" href={pdf} target="_blank" rel="noreferrer">{approved ? "View PDF" : "Preview PDF"}</a>
        {approved && <a className="btn btn-small" href={`${pdf}?download`}>Download PDF</a>}
      </div>
      {report.status === "sending_failed" && <div className="px-5 pt-4"><Note tone="bad"><b>Sending failed.</b> {report.error}</Note></div>}
      <div className="space-y-5 px-5 py-5">
        {TITLES.map(([key, title]) => (
          <div key={key}>
            {draft ? (
              <><label className="label" htmlFor={base + key}>{title}</label>
                <textarea id={base + key} className="field" rows={Math.min(12, Math.max(2, Math.ceil(draft[key].length / 70) + draft[key].split("\n").length - 1))} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /></>
            ) : (
              <><h3>{title}</h3><p className={`max-w-[70ch] whitespace-pre-line ${content.sections[key] === "Not provided" ? "text-muted" : ""}`}>{content.sections[key]}</p></>
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-4">
        {draft ? (
          <>
            <button className="btn btn-primary" disabled={pending} onClick={() => run(() => editReport(report.id, report.version, draft), () => setDraft(null))}>Save changes</button>
            <button className="btn" disabled={pending} onClick={() => setDraft(null)}>Cancel</button>
          </>
        ) : (
          <>
            {report.status === "ready" && <ActionButton className="btn btn-primary" disabled={!settled} action={approve.bind(null, report.id, report.version)}>Approve report</ActionButton>}
            {approved && <Link className="btn btn-primary" href={`/reports/send?ids=${report.id}`}>{report.status === "sent" ? "Send again" : "Send to manager"}</Link>}
            <button className="btn" onClick={() => { if (!approved || confirm("Editing removes the approval. You must approve the report again. Continue?")) setDraft({ ...content.sections }); }}>Edit</button>
            <ActionButton action={regenerate.bind(null, report.id)} confirm={edited || approved ? "Write this report again from the answers? Your edits and approval will be replaced. The old version stays in the history." : undefined}>Regenerate</ActionButton>
            {report.status === "ready" && !settled && <p className="w-full text-wait">Confirm the IRO above before you approve.</p>}
          </>
        )}
      </div>
    </div>
  );
}

type A = { key: string; kind: string; prompt: string; options: { value: string; label: string }[] | null; original: string; value: string; corrected: boolean };
export function AnswerList({ submissionId, answers }: { submissionId: string; answers: A[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const { pending, run } = useAction();
  return (
    <div className="panel">
      <h2 className="border-b border-line px-5 py-3.5">Original answers</h2>
      <dl className="divide-y divide-line">
        {answers.map((a) => {
          const options = a.kind === "yesno" ? ["Yes", "No"] : a.options?.map((o) => o.label);
          return (
            <div key={a.key} className="px-5 py-3">
              <dt className="hint">{a.prompt}</dt>
              <dd className="flex items-start justify-between gap-3">
                <span className={`min-w-0 break-words whitespace-pre-line ${a.corrected ? "text-muted line-through" : "font-medium"}`}>{a.original}</span>
                {editing !== a.key && <button className="link shrink-0 text-sm" aria-label={`Fix: ${a.prompt}`} onClick={() => { setEditing(a.key); setText(options ? (options.includes(a.value) ? a.value : options[0]!) : a.value === "I don't know" || a.value === "Not answered" ? "" : a.value); }}>Fix</button>}
              </dd>
              {a.corrected && <dd className="font-medium">{a.value} <span className="font-normal text-muted">(your correction)</span></dd>}
              {editing === a.key && (
                <dd><form className="mt-2" onSubmit={(e) => { e.preventDefault(); run(() => correctAnswer(submissionId, a.key, text), () => setEditing(null)); }}>
                  {options ? <select className="field" aria-label="Correct answer" value={text} onChange={(e) => setText(e.target.value)}>{options.map((o) => <option key={o}>{o}</option>)}</select>
                    : <textarea className="field" aria-label="Correct answer" rows={a.kind === "number" ? 1 : 3} value={text} onChange={(e) => setText(e.target.value)} autoFocus />}
                  <div className="mt-2 flex gap-2"><button className="btn btn-small btn-primary" disabled={pending}>Save correction</button><button type="button" className="btn btn-small" onClick={() => setEditing(null)}>Cancel</button></div>
                </form></dd>
              )}
            </div>
          );
        })}
      </dl>
    </div>
  );
}

export function ClarificationBox({ submissionId, own, name, items }: { submissionId: string; own: boolean; name: string; items: { id: string; question: string; reply: string | null }[] }) {
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState("");
  const { pending, run } = useAction();
  const id = useId();
  return (
    <div className="panel p-5">
      <h2>{own ? "Add more information" : "Ask for clarification"}</h2>
      {items.length > 0 && <ul className="mt-3 space-y-3">{items.map((c) => <li key={c.id}><p className="hint">{c.question}</p><p className={c.reply ? "font-medium whitespace-pre-line" : "text-wait"}>{c.reply ?? `Waiting for ${name}`}</p></li>)}</ul>}
      <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => askClarification(submissionId, question, own ? reply : undefined), () => { setQuestion(""); setReply(""); }); }}>
        <div><label className="label" htmlFor={id}>{own ? "What is it about?" : `Question for ${name}`}</label><textarea id={id} className="field" rows={2} required maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} /></div>
        {own && <div><label className="label" htmlFor={id + "r"}>Information</label><textarea id={id + "r"} className="field" rows={3} required value={reply} onChange={(e) => setReply(e.target.value)} /></div>}
        <button className="btn" disabled={pending}>{own ? "Add" : "Send question"}</button>
      </form>
    </div>
  );
}

export function IroResolver({ submissionId, note, current, candidates, iros, reported }: {
  submissionId: string; note: string | null; current: string | null; candidates: { id: string; name: string; location: string }[]; iros: { id: string; name: string; location: string }[]; reported: IroValues;
}) {
  const [other, setOther] = useState("");
  const [creating, setCreating] = useState(false);
  const [values, setValues] = useState<IroValues>(reported);
  const { pending, run } = useAction();
  const label = (i: { name: string; location: string }) => [i.name, i.location].filter(Boolean).join(", ");
  return (
    <Note>
      <h2 className="text-wait">{current ? "Is this IRO correct?" : "Which IRO was visited?"}</h2>
      <p>Reported as “{reported.name || "no name"}”{reported.location ? `, ${reported.location}` : ""}. {note}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {current && <ActionButton className="btn btn-primary" action={resolveSubmissionIro.bind(null, submissionId, { iroId: current })}>Yes, confirm</ActionButton>}
        {candidates.map((c) => <ActionButton key={c.id} action={resolveSubmissionIro.bind(null, submissionId, { iroId: c.id })}>It is {label(c)}</ActionButton>)}
        {!creating && <button className="btn" onClick={() => setCreating(true)}>{current ? "Correct the details" : "It is a new IRO"}</button>}
      </div>
      {iros.some((i) => i.id !== current) && !creating && (
        <div className="mt-3 flex max-w-lg flex-wrap gap-2">
          <select className="field flex-1" aria-label="Choose another IRO" value={other} onChange={(e) => setOther(e.target.value)}><option value="">Choose another IRO…</option>{iros.filter((i) => i.id !== current).map((i) => <option key={i.id} value={i.id}>{label(i)}</option>)}</select>
          <button className="btn" disabled={!other || pending} onClick={() => run(() => resolveSubmissionIro(submissionId, { iroId: other }))}>Use this IRO</button>
        </div>
      )}
      {creating && (
        <form className="mt-4 max-w-lg space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => (current ? saveIro(current, values) : resolveSubmissionIro(submissionId, { create: values }))); }}>
          <IroFields values={values} onChange={setValues} />
          <div className="flex gap-2"><button className="btn btn-primary" disabled={pending}>{current ? "Save and confirm" : "Create IRO"}</button><button type="button" className="btn" onClick={() => setCreating(false)}>Cancel</button></div>
        </form>
      )}
    </Note>
  );
}
