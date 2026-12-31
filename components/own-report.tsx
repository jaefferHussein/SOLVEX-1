"use client";
import { useRef, useState } from "react";
import { anotherOwn, saveOwnAnswer, submitOwn } from "@/app/actions";
import { nextQuestion, optionsOf, parseAnswer, toMap, visibleQuestions, type Answer, type Question } from "@/lib/engine";
import { ActionButton, useAction } from "./client";

type State = "saving" | "saved" | string;

/** One page with every question. Each answer is saved as soon as you leave the field. */
export function OwnReportForm({ amId, questions, initial, preset }: { amId: string; questions: Question[]; initial: Answer[]; preset: boolean }) {
  const [answers, setAnswers] = useState(() => toMap(initial));
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(initial.map((a) => [a.question_key, a.is_unknown || questions.find((q) => q.key === a.question_key)?.options?.some((o) => o.value === a.value) ? "" : a.raw])));
  const [state, setState] = useState<Record<string, State>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const { pending, run } = useAction();
  const visible = visibleQuestions(questions, answers, preset);
  const left = visible.filter((q) => !answers.has(q.key)).length;

  const save = (q: Question, input: string | null) => {
    if (input !== null && !input.trim()) return;
    const parsed = input === null ? null : parseAnswer(q, input);
    if (parsed && !parsed.ok) return setState((s) => ({ ...s, [q.key]: parsed.error }));
    const old = answers.get(q.key);
    const value = parsed?.ok ? parsed : { raw: "I don't know", value: null, unknown: true };
    if (old && old.raw === value.raw && old.is_unknown === value.unknown && state[q.key] === "saved") return;
    setAnswers((m) => new Map(m).set(q.key, { question_key: q.key, raw: value.raw, value: value.value, is_unknown: value.unknown }));
    setState((s) => ({ ...s, [q.key]: "saving" }));
    // One at a time and in order, so a slow connection cannot overwrite a newer answer.
    queue.current = queue.current.then(async () => {
      let error: string | null = "Not saved. Check your connection and try again.";
      try { const r = await saveOwnAnswer(amId, q.key, input); error = r.ok ? null : r.error; } catch { /* keep the connection message */ }
      setState((s) => ({ ...s, [q.key]: error ?? "saved" }));
    });
  };
  const failed = Object.values(state).some((s) => s !== "saved" && s !== "saving");
  const next = nextQuestion(questions, answers, preset);

  return (
    <div className="max-w-2xl">
      <ol className="space-y-7">
        {visible.map((q) => {
          const a = answers.get(q.key), s = state[q.key], options = optionsOf(q), bad = s && s !== "saved" && s !== "saving";
          return (
            <li key={q.key} id={q.key}>
              <fieldset>
                <legend className="label whitespace-pre-line">{q.prompt}{q.required && <span className="font-normal text-muted"> (required)</span>}</legend>
                {options.length ? (
                  <div className="flex flex-wrap gap-2">
                    {options.map((o) => {
                      const on = !!a && !a.is_unknown && (q.kind === "yesno" ? a.value === (o.value === "yes") : a.value === o.value);
                      return <label key={o.value} className={`btn has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand ${on ? "btn-primary" : ""}`}><input type="radio" className="sr-only" name={q.key} checked={on} onChange={() => { setTexts((t) => ({ ...t, [q.key]: "" })); save(q, o.label); }} />{o.label}</label>;
                    })}
                    {q.kind === "text" && <textarea className="field" rows={2} placeholder="Or type your own answer" aria-label={`${q.prompt} (own answer)`} aria-invalid={!!bad} value={texts[q.key] ?? ""} onChange={(e) => setTexts({ ...texts, [q.key]: e.target.value })} onBlur={(e) => save(q, e.target.value)} />}
                  </div>
                ) : q.kind === "number" ? (
                  <input className="field max-w-48" inputMode="decimal" aria-label={q.prompt} aria-invalid={!!bad} value={texts[q.key] ?? ""} onChange={(e) => setTexts({ ...texts, [q.key]: e.target.value })} onBlur={(e) => save(q, e.target.value)} />
                ) : (
                  <textarea className="field" rows={["iro_name", "iro_location", "owner_name", "points_and_clerks"].includes(q.key) ? 1 : 3} aria-label={q.prompt} aria-invalid={!!bad} value={texts[q.key] ?? ""} onChange={(e) => setTexts({ ...texts, [q.key]: e.target.value })} onBlur={(e) => save(q, e.target.value)} />
                )}
                <div className="mt-1.5 flex min-h-6 items-center justify-between gap-3 text-sm">
                  <label className="flex items-center gap-2 text-muted"><input type="checkbox" checked={!!a?.is_unknown} onChange={(e) => { if (e.target.checked) { setTexts({ ...texts, [q.key]: "" }); save(q, null); } }} />I don’t know</label>
                  <span aria-live="polite" className={bad ? "font-medium text-bad" : "text-muted"}>{s === "saving" ? "Saving…" : s === "saved" ? "Saved" : s}</span>
                </div>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <div className="mt-8 flex flex-wrap items-center gap-4 border-t border-line pt-5">
        <button className="btn btn-primary" disabled={pending || left > 0 || failed} onClick={() => run(async () => { await queue.current; return submitOwn(amId); })}>{pending ? "Submitting…" : "Submit my report"}</button>
        {next ? <a className="link" href={`#${next.key}`}>{left} question{left === 1 ? "" : "s"} left</a> : failed ? <span className="text-bad">Fix the answers marked in red.</span> : <span className="text-muted">All questions answered.</span>}
      </div>
    </div>
  );
}

export function AnotherLocation({ amId }: { amId: string }) {
  return (
    <div className="panel max-w-xl p-6">
      <h2>Your report is saved. Did you visit another location today?</h2>
      <p className="mt-1 mb-5 text-muted">Each location gets its own report.</p>
      <div className="flex flex-wrap gap-2">
        <ActionButton className="btn btn-primary" action={anotherOwn.bind(null, amId, false)}>No, I’m finished</ActionButton>
        <ActionButton action={anotherOwn.bind(null, amId, true)}>Yes, add another</ActionButton>
      </div>
    </div>
  );
}
