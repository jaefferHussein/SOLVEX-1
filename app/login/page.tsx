"use client";
import { useActionState } from "react";
import { signIn } from "./actions";

export default function Login() {
  const [error, action, pending] = useActionState(signIn, null);
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <form action={action} className="panel w-full max-w-sm p-6 sm:p-8">
        <h1>EXM GLOBAL <span aria-hidden>🤝</span> Afropay</h1>
        <p className="mt-1 mb-6 text-muted">Daily Rollout Reports for DHL IROs</p>
        <label className="label" htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required className="field mb-4" />
        <label className="label" htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className="field" />
        {error && <p role="alert" className="mt-3 font-medium text-bad">{error}</p>}
        <button className="btn btn-primary mt-6 w-full" disabled={pending}>{pending ? "Logging in…" : "Log in"}</button>
      </form>
    </main>
  );
}
