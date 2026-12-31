"use client";
import { useState } from "react";
import { markSent, sendReports, shareReports, stopShare } from "@/app/actions";
import { dateTime } from "@/lib/time";
import { ActionButton, useAction } from "./client";
import { ManagerForm } from "./manager-form";

export function SendForm({ ids, repeat, name }: { ids: string[]; repeat: boolean; name: string }) {
  const [again, setAgain] = useState(false);
  return (
    <>
      {repeat && <label className="mb-4 flex items-center gap-2"><input type="checkbox" className="size-4.5" checked={again} onChange={(e) => setAgain(e.target.checked)} />Send again the reports that {name} already received</label>}
      <ActionButton className="btn btn-primary" disabled={repeat && !again} action={sendReports.bind(null, ids, again)} goTo="/reports">Send {ids.length} report{ids.length === 1 ? "" : "s"} to {name}</ActionButton>
    </>
  );
}

/** A private address the administrator gives to the manager by hand. */
export function ShareLink({ manager, ids, names, done, days, active }: { manager: { name: string; email: string; telegram?: string } | null; ids: string[]; names: string[]; done: boolean; days: number; active: { id: string; created_at: Date; expires_at: Date; last_opened_at: Date | null; reports: number }[] }) {
  const [link, setLink] = useState<{ url: string; copied: boolean } | null>(null);
  const { pending, run } = useAction();
  const [editing, setEditing] = useState(false);
  const message = (url: string) => `Hello${manager ? ` ${manager.name}` : ""}, here ${ids.length === 1 ? "is our rollout report" : "are our rollout reports"}: ${url}`;
  const copy = async (url: string) => {
    let copied = false;
    try { await navigator.clipboard.writeText(url); copied = true; } catch { /* the link is shown for manual copying */ }
    setLink({ url, copied });
  };
  return (
    <section className="panel mb-8 p-5">
      <h2>Link for your manager</h2>
      {manager && !editing ? <p className="mt-1">To: <b>{manager.name}</b>{[manager.telegram && `@${manager.telegram}`, manager.email].filter(Boolean).map((x) => `, ${x}`)} <button className="link ml-2 text-sm" onClick={() => setEditing(true)}>Change</button></p>
        : <div className="my-4 rounded-lg bg-panel p-4"><p className="mb-3 font-medium">Who receives your reports?</p><ManagerForm initial={{ name: manager?.name ?? "", email: manager?.email ?? "", telegram: manager?.telegram ?? "" }} onDone={() => setEditing(false)} /></div>}
      <p className="mt-1 mb-4 max-w-prose text-muted">Your manager opens the link and reads {ids.length === 1 ? "this report" : `these ${ids.length} reports`}, without a login. Anyone who has the link can open it. It works for {days} days.</p>
      <ul className="mb-4 list-disc space-y-0.5 pl-5">{names.map((n) => <li key={n}>{n}</li>)}</ul>
      <button className={`btn ${link ? "" : "btn-primary"}`} disabled={pending} onClick={() => run(() => shareReports(ids), (r) => copy(location.origin + r.data!))}>{pending ? "Working…" : link ? "Create another link" : "Create link"}</button>
      {link && (
        <div className="mt-4 rounded-lg bg-brand-soft px-4 py-3">
          <p className="font-medium">{link.copied ? "Link copied. Paste it in a message to your manager." : "Copy this link and send it to your manager."}</p>
          <p className="mt-1 text-sm break-all select-all" data-testid="share-link">{link.url}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-small" onClick={() => copy(link.url)}>Copy link</button>
            <a className="btn btn-small" href={link.url} target="_blank" rel="noreferrer">Open it</a>
            {manager?.telegram ? <a className="btn btn-small" href={`https://t.me/${manager.telegram}?text=${encodeURIComponent(message(link.url))}`} target="_blank" rel="noreferrer">Send to {manager.name} in Telegram</a>
              : <a className="btn btn-small" href={`https://t.me/share/url?url=${encodeURIComponent(link.url)}`} target="_blank" rel="noreferrer">Share in Telegram</a>}
            {manager?.email && <a className="btn btn-small" href={`mailto:${manager.email}?subject=${encodeURIComponent("Afropay rollout report")}&body=${encodeURIComponent(message(link.url))}`}>Email {manager.name}</a>}
          </div>
        </div>
      )}
      {(link || active.length > 0) && !done && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <ActionButton className={`btn ${link ? "btn-primary" : ""}`} action={markSent.bind(null, ids)} goTo="/reports">I sent the link to my manager</ActionButton>
          <span className="hint">Press this after you send it, so the report leaves your to-do list.</span>
        </div>
      )}
      {active.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <h3>Working links</h3>
          <ul className="mt-2 space-y-2">{active.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span>Made {dateTime(s.created_at)}, {s.reports} report{s.reports === 1 ? "" : "s"}. {s.last_opened_at ? `Last opened ${dateTime(s.last_opened_at)}.` : "Not opened yet."}</span>
              <ActionButton className="btn btn-small btn-danger" action={stopShare.bind(null, s.id)} confirm="Turn off this link? Whoever has it can no longer open the reports.">Turn off</ActionButton>
            </li>
          ))}</ul>
        </div>
      )}
    </section>
  );
}
