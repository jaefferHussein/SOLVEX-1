"use client";
import { useState } from "react";
import { inviteManager, removeManagerChat, sendToManagerChat } from "@/app/actions";
import { ActionButton, useAction } from "./client";
import { Simulated } from "./ui";

/** Connect once. After that every approved report goes to the manager's Telegram as a PDF with one press. */
export function ConnectManager({ chat, simulated }: { chat: { name: string; username: string | null } | null; simulated: boolean }) {
  const [link, setLink] = useState<{ url: string; copied: boolean } | null>(null);
  const { pending, run } = useAction();
  if (chat) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p><b className="text-good">Connected in Telegram:</b> {chat.name}{chat.username && `, @${chat.username}`} {simulated && <Simulated />}</p>
        <ActionButton className="btn btn-small btn-danger" action={removeManagerChat} confirm="Disconnect your manager? You can connect again with a new link.">Disconnect</ActionButton>
      </div>
    );
  }
  const create = () => run(() => inviteManager(), async (r) => {
    const url = r.data!.startsWith("/") ? location.origin + r.data! : r.data!;
    let copied = false;
    try { await navigator.clipboard.writeText(url); copied = true; } catch { /* the link is shown for manual copying */ }
    setLink({ url, copied });
  });
  return (
    <div>
      <p className="font-semibold">Send PDFs straight to your manager’s Telegram</p>
      <p className="mt-1 mb-3 max-w-prose text-muted">You do this once. Your manager opens the link and presses Start. After that, you send reports with one button, without making a link each time.</p>
      <button className="btn btn-primary" disabled={pending} onClick={create}>{pending ? "Working…" : link ? "Create a new connection link" : "Connect my manager"}</button>
      {link && (
        <div className="mt-3 rounded-lg bg-brand-soft px-4 py-3">
          <p className="font-medium">{link.copied ? "Link copied." : "Copy this link."} Send it to your manager only. It works once and for 7 days.</p>
          <p className="mt-1 text-sm break-all select-all" data-testid="connect-link">{link.url}</p>
        </div>
      )}
    </div>
  );
}

export function SendToChat({ ids, repeat, name }: { ids: string[]; repeat: boolean; name: string }) {
  const [again, setAgain] = useState(false);
  return (
    <>
      {repeat && <label className="mb-3 flex items-center gap-2"><input type="checkbox" className="size-4.5" checked={again} onChange={(e) => setAgain(e.target.checked)} />Send again what {name} already received</label>}
      <ActionButton className="btn btn-primary" disabled={repeat && !again} action={sendToManagerChat.bind(null, ids, again)} goTo="/reports">Send PDF to {name}</ActionButton>
    </>
  );
}
