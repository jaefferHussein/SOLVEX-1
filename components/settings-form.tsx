"use client";
import { useState } from "react";
import { saveQuestions, saveSettings } from "@/app/actions";
import type { VisitType } from "@/lib/types";
import { useAction } from "./client";

export function SettingsForm({ whatsapp, ...p }: { name: string; email: string; channel: "whatsapp" | "telegram" | null; whatsapp: boolean }) {
  const [v, setV] = useState(p);
  const { pending, run } = useAction();
  return (
    <form className="panel max-w-2xl space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); run(() => saveSettings({ name: v.name, email: v.email, adminChannel: v.channel })); }}>
      <h2>Your manager</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label><span className="label">Name</span><input className="field" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
        <label><span className="label">Email</span><input className="field" type="email" required value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
      </div>
      <label className="block"><span className="label">Also tell me when all reports are received</span>
        <select className="field sm:max-w-72" value={v.channel ?? ""} onChange={(e) => setV({ ...v, channel: (e.target.value || null) as typeof v.channel })}><option value="">Only in SOLVEX</option><option value="telegram">On my Telegram</option>{whatsapp && <option value="whatsapp">On my WhatsApp</option>}</select></label>
      <button className="btn btn-primary" disabled={pending}>Save settings</button>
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
