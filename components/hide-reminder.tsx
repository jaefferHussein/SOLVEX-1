"use client";
import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { cancelVisit, hideReminder } from "@/app/actions";
import { useAction } from "./client";

const CROSS = "absolute top-2 right-2 grid size-11 place-items-center rounded-lg text-muted hover:bg-white/10 hover:text-ink";

/** The X on a reminder. A finished visit is simply hidden. A pending one can also be cancelled. */
export function HideReminder({ id, phase, waiting, received }: { id: string; phase: "pending" | "done"; waiting: string[]; received: number }) {
  const { pending, run } = useAction();
  const hide = () => run(() => hideReminder(id, phase));
  if (phase === "done") return <button type="button" aria-label="Hide this reminder" title="Hide this reminder" disabled={pending} onClick={hide} className={CROSS}><X size={20} aria-hidden /></button>;
  return <CancelVisit id={id} waiting={waiting} received={received} hide={hide} />;
}

export function CancelVisit({ id, waiting, received, hide }: { id: string; waiting: string[]; received: number; hide?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sure, setSure] = useState(!hide);
  const { pending, run } = useAction();
  const title = useId();
  const open = () => { setSure(!hide); dialog.current?.showModal(); };
  const names = waiting.join(", ");
  return (
    <>
      {hide ? <button type="button" aria-label="Remove this reminder" title="Remove this reminder" onClick={open} className={CROSS}><X size={20} aria-hidden /></button>
        : <button type="button" className="btn btn-danger" onClick={open}>Cancel this visit</button>}
      <dialog ref={dialog} aria-labelledby={title} className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-xl border border-line p-6 text-ink backdrop:bg-black/70">
        {!sure ? (
          <>
            <h2 id={title}>Remove this reminder?</h2>
            <p className="mt-2 text-muted">Still waiting for {names}.</p>
            <ul className="mt-4 space-y-2">
              <li><b>Hide from Home:</b> the visit goes on, and they can still answer.</li>
              <li><b>Cancel the visit:</b> stop waiting for them.</li>
            </ul>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn" autoFocus onClick={() => dialog.current?.close()}>Keep it</button>
              <button type="button" className="btn btn-danger" onClick={() => setSure(true)}>Cancel the visit</button>
              <button type="button" className="btn btn-primary" onClick={() => { dialog.current?.close(); hide!(); }}>Hide from Home</button>
            </div>
          </>
        ) : (
          <>
            <h2 id={title}>Are you sure you want to cancel this visit?</h2>
            <p className="mt-2 text-muted">{names} can no longer answer it, and unfinished answers are {received ? "not used" : "deleted"}. {received ? `The ${received === 1 ? "report" : `${received} reports`} you already received ${received === 1 ? "stays" : "stay"}.` : "The visit disappears completely."} <b className="text-bad">You cannot undo this.</b></p>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn" autoFocus disabled={pending} onClick={() => dialog.current?.close()}>No, keep it</button>
              <button type="button" className="btn btn-delete" disabled={pending} onClick={() => run(() => cancelVisit(id), (r) => { dialog.current?.close(); if (!hide && r.data === "deleted") location.assign("/assignments"); })}>{pending ? "Cancelling…" : "Yes, cancel the visit"}</button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
