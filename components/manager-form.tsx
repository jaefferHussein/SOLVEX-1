"use client";
import { useState } from "react";
import { saveManager } from "@/app/actions";
import { useAction } from "./client";

export type ManagerValues = { name: string; email: string; telegram: string };

/** Who receives the reports. One way to reach the manager is enough. */
export function ManagerForm({ initial, onDone }: { initial: ManagerValues; onDone?: () => void }) {
  const [v, setV] = useState(initial);
  const { pending, run } = useAction();
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => saveManager(v), onDone); }}>
      <div className="grid gap-4 sm:grid-cols-3">
        <label><span className="label">Manager’s name</span><input className="field" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
        <label><span className="label">Telegram username</span><input className="field" placeholder="@username" autoCapitalize="none" value={v.telegram} onChange={(e) => setV({ ...v, telegram: e.target.value })} /></label>
        <label><span className="label">Manager’s email</span><input className="field" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
      </div>
      <div className="flex flex-wrap items-center gap-3"><button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save manager"}</button><span className="hint">Telegram or email, one is enough.</span></div>
    </form>
  );
}
