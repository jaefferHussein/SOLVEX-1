"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { newAssignment } from "@/app/actions";
import { VISIT_LABEL, type ChatChannel, type VisitType } from "@/lib/types";
import { useAction } from "./client";
import { Empty, Note, PageHead, Simulated } from "./ui";

type Member = { id: string; full_name: string; is_self: boolean; whatsapp: boolean; has_number: boolean; telegram: boolean; preferred: ChatChannel | null; is_available: boolean };
type Props = { visitType: VisitType; members: Member[]; iros: { id: string; name: string; location: string }[]; day: string; simulated: Record<ChatChannel, boolean>; whatsapp: boolean };
const NAMES: Record<ChatChannel, string> = { whatsapp: "WhatsApp", telegram: "Telegram" };

export function NewAssignmentForm({ visitType, members, iros, day, simulated, whatsapp }: Props) {
  const [chosen, setChosen] = useState<Record<string, ChatChannel[]>>({});
  const [iroId, setIroId] = useState("");
  const [preview, setPreview] = useState(false);
  // One key per form: pressing the button twice can only create one assignment.
  const [clientKey] = useState(() => crypto.randomUUID());
  const { pending, run } = useAction();
  const router = useRouter();
  const visit = VISIT_LABEL[visitType];
  const picked = members.filter((m) => chosen[m.id]);
  const noChannel = picked.filter((m) => !m.is_self && !chosen[m.id]!.length);

  const toggle = (m: Member) => setChosen((c) => {
    const { [m.id]: had, ...rest } = c;
    if (had) return rest;
    const start: ChatChannel | null = m.preferred && m[m.preferred] ? m.preferred : m.whatsapp ? "whatsapp" : m.telegram ? "telegram" : null;
    return { ...c, [m.id]: m.is_self || !start ? [] : [start] };
  });
  const setChannel = (m: Member, ch: ChatChannel, on: boolean) => setChosen((c) => ({ ...c, [m.id]: on ? [...c[m.id]!, ch] : c[m.id]!.filter((x) => x !== ch) }));
  const send = () => run(
    () => newAssignment({ clientKey, visitType, presetIroId: iroId || null, members: picked.map((m) => ({ id: m.id, channels: chosen[m.id] })) }),
    (r) => { const self = picked.length === 1 && picked[0]!.is_self; router.push(self ? `/assignments/${r.id}?start=1` : `/assignments/${r.id}`); },
  );

  if (!members.length) return <><PageHead title={visit} /><Empty title="No team members yet"><Link href="/members" className="link">Add your team members</Link> first.</Empty></>;

  if (preview) {
    const iro = iros.find((i) => i.id === iroId);
    const chat = picked.filter((m) => !m.is_self);
    return (
      <>
        <PageHead title="Check before sending" sub={`${visit}, ${day}`} />
        <ul className="panel mb-5 divide-y divide-line">
          {picked.map((m) => (
            <li key={m.id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-5 py-3.5">
              <span className="font-semibold">{m.full_name}</span>
              <span className="flex flex-wrap items-center gap-2">{m.is_self ? "Internal report: answer inside SOLVEX" : chosen[m.id]!.map((c) => <span key={c} className="flex items-center gap-1.5">{NAMES[c]}{simulated[c] && <Simulated />}</span>)}</span>
            </li>
          ))}
        </ul>
        <p className="mb-5"><b>IRO:</b> {iro ? `${iro.name}${iro.location ? `, ${iro.location}` : ""}. The team will confirm it.` : "Location pending. The team will provide it."}</p>
        {chat.length > 0 && (
          <div className="panel mb-5 p-5">
            <h2 className="mb-2">First message</h2>
            <p className="max-w-prose">Hello {chat[0]!.full_name.split(" ")[0]}. Please report your {visit} visit for {day}. It takes about 5 minutes. Press Start when you are ready.</p>
          </div>
        )}
        {picked.some((m) => !m.is_available) && <div className="mb-5"><Note>{picked.filter((m) => !m.is_available).map((m) => m.full_name).join(", ")} is marked as unavailable.</Note></div>}
        {chat.some((m) => chosen[m.id]!.some((c) => simulated[c])) && <div className="mb-5"><Note>Simulated channels do not send real messages yet. You can answer for the team on the Simulator page.</Note></div>}
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={send} disabled={pending}>{pending ? "Creating…" : chat.length ? "Confirm and send" : "Create assignment"}</button>
          <button className="btn" onClick={() => setPreview(false)} disabled={pending}>Change</button>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHead title={visitType === "new_iro" ? "New IRO visit" : "Follow-up visit"} sub="Choose who is going out. The team tells you the location in their answers." />
      {visitType === "follow_up" && (
        <div className="mb-6 max-w-md">
          <label className="label" htmlFor="iro">Which IRO? (optional)</label>
          <select id="iro" className="field" value={iroId} onChange={(e) => setIroId(e.target.value)}>
            <option value="">I don’t know</option>
            {iros.map((i) => <option key={i.id} value={i.id}>{i.name}{i.location ? `, ${i.location}` : ""}</option>)}
          </select>
        </div>
      )}
      <h2 className="mb-3">Team members</h2>
      <ul className="panel divide-y divide-line">
        {members.map((m) => {
          const on = !!chosen[m.id];
          return (
            <li key={m.id} className={on ? "bg-brand-soft/50" : ""}>
              <label className="flex min-h-14 items-center gap-3 px-5 py-3">
                <input type="checkbox" className="size-5" checked={on} onChange={() => toggle(m)} />
                <span className="flex-1 font-semibold">{m.full_name}{m.is_self && <span className="font-normal text-muted">: Administrator / Field Team Member</span>}</span>
                {!m.is_available && <span className="text-sm font-medium text-wait">Unavailable</span>}
              </label>
              {on && (
                <div className="px-5 pb-4 pl-13">
                  {m.is_self ? <p>Internal report: answer inside SOLVEX.</p> : (
                    <fieldset>
                      <legend className="hint mb-1">Send through</legend>
                      <div className="flex flex-wrap gap-x-6">
                        {(whatsapp ? ["whatsapp", "telegram"] as const : ["telegram"] as const).map((c) => (
                          <div key={c}>
                            <label className={`flex min-h-10 items-center gap-2 ${m[c] ? "" : "text-muted"}`}>
                              <input type="checkbox" className="size-4.5" disabled={!m[c]} checked={chosen[m.id]!.includes(c)} onChange={(e) => setChannel(m, c, e.target.checked)} />
                              {NAMES[c]}{m.preferred === c && m[c] ? " (preferred)" : ""}
                            </label>
                            {!m[c] && <p className="hint">{c === "telegram" ? "Not connected. Send an invite link from Team Members." : m.has_number ? "This person has not agreed to WhatsApp messages yet." : "No WhatsApp number saved."}</p>}
                          </div>
                        ))}
                      </div>
                    </fieldset>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button className="btn btn-primary" disabled={!picked.length || noChannel.length > 0} onClick={() => setPreview(true)}>Preview{picked.length ? ` (${picked.length} selected)` : ""}</button>
        {noChannel.length > 0 && <p className="text-wait">{whatsapp ? "Choose a channel for" : "Connect Telegram first for"} {noChannel.map((m) => m.full_name).join(", ")}.</p>}
      </div>
    </>
  );
}
