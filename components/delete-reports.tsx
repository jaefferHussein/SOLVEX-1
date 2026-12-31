"use client";
import { useId, useRef } from "react";
import { Trash2 } from "lucide-react";
import { removeReports } from "@/app/actions";
import { useAction } from "./client";

/** Always asks first. Cancel has the focus, so pressing Enter by accident deletes nothing. */
export function DeleteReports({ ids, names, onDone, goTo, label = "Delete" }: { ids: string[]; names: string[]; onDone?: () => void; goTo?: string; label?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { pending, run } = useAction();
  const id = useId();
  const many = ids.length !== 1;
  return (
    <>
      <button type="button" className="btn btn-danger" disabled={!ids.length} onClick={() => dialog.current?.showModal()}><Trash2 size={17} aria-hidden />{label}</button>
      <dialog ref={dialog} aria-labelledby={id} className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-xl border border-line p-6 text-ink backdrop:bg-black/70">
        <h2 id={id}>Are you sure you want to delete {many ? `these ${ids.length} reports` : "this report"}?</h2>
        <ul className="mt-3 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5">{names.map((n, i) => <li key={ids[i]}>{n}</li>)}</ul>
        <p className="mt-3 text-muted">The answers, the PDF and the manager’s link to {many ? "them" : "it"} are deleted too. <b className="text-bad">You cannot undo this.</b> A PDF that your manager already received stays with them.</p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" autoFocus disabled={pending} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="btn btn-delete" disabled={pending} onClick={() => run(() => removeReports(ids), () => { dialog.current?.close(); onDone?.(); if (goTo) location.assign(goTo); })}>{pending ? "Deleting…" : `Yes, delete ${many ? `${ids.length} reports` : "it"}`}</button>
        </div>
      </dialog>
    </>
  );
}
