"use client";
import { useId, useState } from "react";
import { mergeIro, saveIro } from "@/app/actions";
import { useAction } from "./client";
import { useRouter } from "next/navigation";

export type IroValues = { name: string; location: string; branch_type: string | null; owner_name?: string };
export function IroFields({ values, onChange, owner }: { values: IroValues; onChange: (v: IroValues) => void; owner?: boolean }) {
  const id = useId();
  return (
    <>
      <div><label className="label" htmlFor={id + "n"}>IRO name</label><input id={id + "n"} className="field" required value={values.name} onChange={(e) => onChange({ ...values, name: e.target.value })} /></div>
      <div><label className="label" htmlFor={id + "l"}>Location</label><input id={id + "l"} className="field" value={values.location} onChange={(e) => onChange({ ...values, location: e.target.value })} /></div>
      <div><label className="label" htmlFor={id + "t"}>Type</label>
        <select id={id + "t"} className="field" value={values.branch_type ?? ""} onChange={(e) => onChange({ ...values, branch_type: e.target.value || null })}><option value="">Not known</option><option value="iro">IRO</option><option value="branch">DHL branch</option><option value="headquarters">DHL Headquarters</option></select></div>
      {owner && <div><label className="label" htmlFor={id + "o"}>Owner or responsible person</label><input id={id + "o"} className="field" value={values.owner_name ?? ""} onChange={(e) => onChange({ ...values, owner_name: e.target.value })} /></div>}
    </>
  );
}
export function IroEditor({ id, initial, others }: { id: string; initial: IroValues; others: { id: string; name: string; location: string }[] }) {
  const [values, setValues] = useState(initial);
  const [into, setInto] = useState("");
  const { pending, run } = useAction();
  const router = useRouter();
  const target = others.find((o) => o.id === into);
  return (
    <div className="space-y-6">
      <form className="panel space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); run(() => saveIro(id, values)); }}>
        <h2>Details</h2>
        <IroFields values={values} onChange={setValues} owner />
        <button className="btn btn-primary" disabled={pending}>Save and confirm</button>
        <p className="hint">Unsent reports take over the new name and location. Approved ones need your approval again.</p>
      </form>
      {others.length > 0 && (
        <div className="panel space-y-3 p-5">
          <h2>Merge a duplicate</h2>
          <p className="text-muted">Move all visits and reports of this IRO to another one.</p>
          <select className="field" aria-label="Merge into" value={into} onChange={(e) => setInto(e.target.value)}><option value="">Choose the IRO to keep…</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}{o.location ? `, ${o.location}` : ""}</option>)}</select>
          <button className="btn btn-danger" disabled={!into || pending} onClick={() => { if (confirm(`Merge ${initial.name} into ${target!.name}? This cannot be undone.`)) run(() => mergeIro(id, into), () => router.push(`/iros/${into}`)); }}>Merge</button>
        </div>
      )}
    </div>
  );
}
