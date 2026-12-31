"use client";
import { useState } from "react";
import { changePassword } from "@/app/actions";
import { useAction } from "./client";

const EMPTY = { current: "", next: "", again: "" };
export function PasswordForm({ email }: { email: string }) {
  const [v, setV] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useAction();
  const field = (k: keyof typeof EMPTY, label: string, complete: string) => (
    <label><span className="label">{label}</span><input className="field" type="password" required autoComplete={complete} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  );
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      setError(null);
      if (v.next !== v.again) return setError("The two new passwords are not the same.");
      run(() => changePassword(v.current, v.next), () => setV(EMPTY), setError);
    }}>
      <input type="hidden" autoComplete="username" value={email} readOnly />
      <div className="grid gap-4 sm:grid-cols-3">{field("current", "Current password", "current-password")}{field("next", "New password", "new-password")}{field("again", "New password again", "new-password")}</div>
      {error && <p role="alert" className="font-medium text-bad">{error}</p>}
      <div className="flex flex-wrap items-center gap-3"><button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Change password"}</button><span className="hint">At least 10 characters. Other devices are logged out.</span></div>
    </form>
  );
}
