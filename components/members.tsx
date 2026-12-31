"use client";
import { useId, useRef, useState } from "react";
import { Plus, SlidersHorizontal } from "lucide-react";
import { inviteTelegram, saveMember, setMemberActive } from "@/app/actions";
import { ActionButton, useAction } from "./client";
import { Badge, Empty, PageHead } from "./ui";

export type MemberRow = {
  id: string; full_name: string; whatsapp_number: string | null; whatsapp_consent: boolean; telegram: boolean; telegram_username: string | null;
  preferred_channel: "whatsapp" | "telegram" | null; is_available: boolean; is_active: boolean; is_self: boolean;
};
type Form = { id: string | null; full_name: string; whatsapp_number: string; whatsapp_consent: boolean; preferred_channel: "whatsapp" | "telegram" | null; is_available: boolean };
const EMPTY: Form = { id: null, full_name: "", whatsapp_number: "", whatsapp_consent: false, preferred_channel: null, is_available: true };

export function MembersView({ rows, telegramSimulated, whatsapp }: { rows: MemberRow[]; telegramSimulated: boolean; whatsapp: boolean }) {
  const [managing, setManaging] = useState(false);
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<"active" | "inactive" | "all">("active");
  const [form, setForm] = useState<Form>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ id: string; url: string; copied: boolean } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const { pending, run } = useAction();
  const id = useId();
  const open = (f: Form) => { setForm(f); setError(null); dialog.current?.showModal(); };
  const list = rows.filter((m) => (show === "all" || m.is_active === (show === "active")) && `${m.full_name} ${m.whatsapp_number ?? ""} ${m.telegram_username ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  const makeInvite = (m: MemberRow) => run(() => inviteTelegram(m.id), async (r) => {
    let copied = false;
    try { await navigator.clipboard.writeText(r.data!); copied = true; } catch { /* the link is shown for manual copying */ }
    setInvite({ id: m.id, url: r.data!, copied });
  });
  return (
    <>
      <PageHead title="Team Members">
        <button className="btn btn-primary" onClick={() => open(EMPTY)}><Plus size={18} aria-hidden />Add New Member</button>
        <button className="btn" aria-pressed={managing} onClick={() => setManaging(!managing)}><SlidersHorizontal size={18} aria-hidden />{managing ? "Done managing" : "Manage Members"}</button>
      </PageHead>
      <div className="mb-4 flex flex-wrap gap-2">
        <input className="field max-w-sm flex-1" type="search" placeholder={whatsapp ? "Search by name or number" : "Search by name"} aria-label="Search members" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="field w-auto" aria-label="Show" value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option></select>
      </div>
      {!list.length ? <Empty title={rows.length ? "No members match" : "No team members yet"}>{!rows.length && "Press Add New Member to register the first person."}</Empty> : (
        <ul className="panel divide-y divide-line">
          {list.map((m) => (
            <li key={m.id} className="px-5 py-4">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <div className="min-w-52 flex-1"><p className="font-semibold">{m.full_name}</p>{m.is_self && <p className="hint">Administrator / Field Team Member</p>}</div>
                <div className="min-w-60 flex-1 text-sm">
                  {whatsapp && <p>WhatsApp: {m.whatsapp_number ? <>{m.whatsapp_number}{!m.whatsapp_consent && <span className="text-wait"> (no consent yet)</span>}</> : <span className="text-muted">not set up</span>}{m.preferred_channel === "whatsapp" && ", preferred"}</p>}
                  <p>Telegram: {m.telegram ? <>connected{m.telegram_username && ` as @${m.telegram_username}`}</> : <span className="text-muted">not connected</span>}{whatsapp && m.preferred_channel === "telegram" && ", preferred"}</p>
                </div>
                <div className="flex gap-2">{!m.is_available && <Badge tone="wait">Unavailable</Badge>}<Badge tone={m.is_active ? "good" : "neutral"}>{m.is_active ? "Active" : "Inactive"}</Badge></div>
              </div>
              {(managing || (!m.telegram && m.is_active)) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {managing && <button className="btn btn-small" onClick={() => open({ id: m.id, full_name: m.full_name, whatsapp_number: m.whatsapp_number ?? "", whatsapp_consent: m.whatsapp_consent, preferred_channel: m.preferred_channel, is_available: m.is_available })}>Edit</button>}
                  {m.is_active && <button className="btn btn-small" disabled={pending} onClick={() => makeInvite(m)}>{m.telegram ? "New Telegram invite link" : "Copy Telegram invite link"}</button>}
                  {managing && <ActionButton className={`btn btn-small ${m.is_active ? "btn-danger" : ""}`} action={setMemberActive.bind(null, m.id, !m.is_active)} confirm={m.is_active ? `Deactivate ${m.full_name}? Old reports are kept.` : undefined}>{m.is_active ? "Deactivate" : "Activate"}</ActionButton>}
                </div>
              )}
              {invite?.id === m.id && (
                <div className="mt-3 rounded-lg bg-brand-soft px-4 py-3">
                  <p className="font-medium">{invite.copied ? "Link copied." : "Copy this link."} Send it to {m.full_name}. It works once and for 7 days.</p>
                  <p className="mt-1 text-sm break-all select-all">{invite.url}</p>
                  {telegramSimulated && <p className="mt-1 text-sm text-wait">Telegram is simulated. <a className="link" href={invite.url}>Open the link here</a> to connect a pretend account.</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <dialog ref={dialog} aria-labelledby={id} className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-line p-6 text-ink backdrop:bg-black/70">
        <form noValidate onSubmit={(e) => { e.preventDefault(); setError(null); run(() => saveMember(form), () => dialog.current?.close(), setError); }}>
          <h2 id={id} className="mb-4">{form.id ? "Edit member" : "Add new member"}</h2>
          <div className="space-y-4">
            <div><label className="label" htmlFor={id + "n"}>Full name</label><input id={id + "n"} className="field" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
            {whatsapp && <div><label className="label" htmlFor={id + "w"}>WhatsApp number</label><input id={id + "w"} className="field" type="tel" placeholder="+251 911 234 567" value={form.whatsapp_number} onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })} />
              <label className="mt-2 flex items-start gap-2"><input type="checkbox" className="mt-1" checked={form.whatsapp_consent} onChange={(e) => setForm({ ...form, whatsapp_consent: e.target.checked })} /><span>This person agreed to receive work messages on WhatsApp. <span className="text-muted">Meta requires this.</span></span></label></div>}
            <p className="hint">Telegram is connected with an invite link after you save.</p>
            {whatsapp && <div><label className="label" htmlFor={id + "p"}>Preferred channel</label><select id={id + "p"} className="field" value={form.preferred_channel ?? ""} onChange={(e) => setForm({ ...form, preferred_channel: (e.target.value || null) as Form["preferred_channel"] })}><option value="">No preference</option><option value="whatsapp">WhatsApp</option><option value="telegram">Telegram</option></select></div>}
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_available} onChange={(e) => setForm({ ...form, is_available: e.target.checked })} />Available for field visits</label>
          </div>
          {error && <p role="alert" className="mt-4 font-medium text-bad">{error}</p>}
          <div className="mt-6 flex justify-end gap-2"><button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button><button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save member"}</button></div>
        </form>
      </dialog>
    </>
  );
}
