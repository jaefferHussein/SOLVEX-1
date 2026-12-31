"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { simulateInbound, simulateTelegramStart } from "@/app/actions";
import type { Button } from "@/lib/types";
import { ActionButton, useAction } from "./client";

export function StartLink({ token }: { token: string }) {
  const router = useRouter();
  const { pending, run } = useAction();
  return <div className="panel mb-6 p-5"><h2>Telegram invite</h2><p className="mb-3 text-muted">On a real phone this opens your bot in Telegram.</p><button className="btn btn-primary" disabled={pending} onClick={() => run(() => simulateTelegramStart(token), (r) => router.push(r.id ? `/simulator?member=${r.id}&channel=telegram` : "/reports"))}>Press Start as this person</button></div>;
}

export function Phone({ memberId, channel, name, messages }: { memberId: string; channel: "whatsapp" | "telegram"; name: string; messages: { id: string; direction: "in" | "out"; body: string; buttons: Button[] | null; status: string }[] }) {
  const [text, setText] = useState("");
  const { pending, run } = useAction();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollTo({ top: end.current.scrollHeight }); }, [messages.length]);
  const lastOut = messages.findLast((m) => m.direction === "out")?.id;
  return (
    <section aria-label={`${name}'s phone`} className="panel overflow-hidden">
      <p className="border-b border-line px-5 py-3 font-semibold">{name}, {channel === "whatsapp" ? "WhatsApp" : "Telegram"}</p>
      <div ref={end} className="h-[28rem] space-y-3 overflow-y-auto bg-panel p-4" data-testid="chat">
        {!messages.length && <p className="text-center text-muted">No messages yet.</p>}
        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.direction === "in" ? "items-end" : "items-start"}`}>
            <p className={`max-w-[85%] rounded-xl px-3.5 py-2 break-words whitespace-pre-line ${m.direction === "in" ? "bg-brand text-on-brand" : "bg-surface"}`}>{m.body}</p>
            {m.buttons && <div className="mt-1.5 flex flex-wrap gap-1.5">{m.buttons.map((b) => <ActionButton key={b.id} className={`btn btn-small ${m.id === lastOut ? "border-brand text-brand" : "text-muted"}`} action={simulateInbound.bind(null, memberId, channel, { action: b.id, text: b.label })}>{b.label}</ActionButton>)}</div>}
          </div>
        ))}
      </div>
      <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) run(() => simulateInbound(memberId, channel, { text }), () => setText("")); }}>
        <input className="field" aria-label="Message" placeholder="Type an answer" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-primary" disabled={pending}>Send</button>
      </form>
    </section>
  );
}
