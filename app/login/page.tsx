"use client";
import { useActionState } from "react";
import { Logo } from "@/components/logo";
import { signIn } from "./actions";

export default function Login() {
  const [error, action, pending] = useActionState(signIn, null);
  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-7 bg-side p-4">
      <Logo light className="text-3xl text-white" />
      <form action={action} className="panel w-[min(24rem,calc(100vw-2rem))] p-6 sm:p-8">
        <h1>Log in</h1>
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
