"use client";
import { useId, useRef, useState } from "react";
import { excuseMember } from "@/app/actions";
import { useAction } from "./client";

export function ExcuseButton({ amId, name }: { amId: string; name: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  const id = useId();
  return (
    <>
      <button type="button" className="btn btn-small" onClick={() => ref.current?.showModal()}>Excuse</button>
      <dialog ref={ref} className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line p-6 text-ink backdrop:bg-black/70">
        <form onSubmit={(e) => { e.preventDefault(); run(() => excuseMember(amId, reason), () => ref.current?.close()); }}>
          <h2>Excuse {name}?</h2>
          <p className="mt-1 mb-4 text-muted">The assignment can then finish without this report.</p>
          <label className="label" htmlFor={id}>Reason</label>
          <input id={id} className="field" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: sick today" />
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>Cancel</button>
            <button className="btn btn-primary" disabled={pending}>Excuse</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
