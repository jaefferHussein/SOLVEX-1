"use client";
import { useState } from "react";
import { saveAdminChannel, saveQuestions } from "@/app/actions";
import type { VisitType } from "@/lib/types";
import { useAction } from "./client";

export function AdminChannelForm({ channel, whatsapp }: { channel: "whatsapp" | "telegram" | null; whatsapp: boolean }) {
  const [v, setV] = useState(channel);
  const { pending, run } = useAction();
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(() => saveAdminChannel(v)); }}>
      <label className="min-w-64"><span className="label">When all reports are received, tell me</span>
        <select className="field" value={v ?? ""} onChange={(e) => setV((e.target.value || null) as typeof v)}><option value="">Only in SOLVEX</option><option value="telegram">On my Telegram</option>{whatsapp && <option value="whatsapp">On my WhatsApp</option>}</select></label>
      <button className="btn" disabled={pending || v === channel}>Save</button>
    </form>
  );
}

export function QuestionsForm({ visitType, title, questions }: { visitType: VisitType; title: string; questions: { key: string; prompt: string }[] }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(questions.map((q) => [q.key, q.prompt])));
  const { pending, run } = useAction();
  const changed = questions.some((q) => v[q.key] !== q.prompt);
  return (
    <form className="panel p-5" onSubmit={(e) => { e.preventDefault(); run(() => saveQuestions(visitType, v)); }}>
      <h2 className="mb-4">{title}</h2>
      <ol className="space-y-4">{questions.map((q, i) => <li key={q.key}><label><span className="label">Question {i + 1}</span><textarea className="field" rows={2} required value={v[q.key]} onChange={(e) => setV({ ...v, [q.key]: e.target.value })} /></label></li>)}</ol>
      <button className="btn btn-primary mt-5" disabled={pending || !changed}>Save {title.toLowerCase()}</button>
    </form>
  );
}
