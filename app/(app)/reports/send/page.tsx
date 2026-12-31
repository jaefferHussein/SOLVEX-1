import type { Metadata } from "next";
import Link from "next/link";
import { ConnectManager, SendToChat } from "@/components/manager-chat";
import { SendForm, ShareLink } from "@/components/send-form";
import { Empty, Note, PageHead, Simulated } from "@/components/ui";
import { isLive } from "@/lib/channels/config";
import { sql } from "@/lib/db";
import { getManager } from "@/lib/deliver";
import { getManagerChat } from "@/lib/manager";
import { activeShares, SHARE_DAYS } from "@/lib/share";
import { fileName, type ReportContent } from "@/lib/report";
export const metadata: Metadata = { title: "Send to manager" };

export default async function Page({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  const ids = ((await searchParams).ids ?? "").split(",").filter((v) => /^[0-9a-f-]{36}$/.test(v)).slice(0, 50);
  const [manager, chat] = await Promise.all([getManager(), getManagerChat()]);
  const rows = ids.length ? await sql<{ id: string; status: string; content: ReportContent; sent: boolean; in_chat: boolean }[]>`
    select r.id, r.status, v.content, exists (select 1 from report_deliveries d where d.report_id = r.id and d.version = r.approved_version and d.recipient = ${manager?.email ?? ""} and d.status in ('queued', 'sent')) as sent,
      exists (select 1 from report_deliveries d where d.report_id = r.id and d.version = r.approved_version and d.recipient = ${chat?.chatId ?? ""} and d.status in ('queued', 'sent')) as in_chat
    from reports r join report_versions v on v.report_id = r.id and v.version = r.approved_version where r.id = any(${ids}::uuid[]) and r.status in ('approved', 'sent', 'sending_failed') order by v.content->>'date', v.content->>'preparedBy'` : [];
  const shares = rows.length ? await activeShares(rows.map((r) => r.id)) : [];
  return (
    <>
      <PageHead title="Send to manager" back={{ href: "/reports", label: "All reports" }} />
      {!rows.length ? <Empty title="No approved reports selected">Go back to <Link className="link" href="/reports">Reports</Link> and select approved ones.</Empty> : (
        <>
          <section className="panel mb-6 p-5">
            {chat ? (
              <>
                <h2>Send in Telegram</h2>
                <p className="mt-1">To: <b>{chat.name}</b>{chat.username && `, @${chat.username}`} {!isLive("telegram") && <Simulated />}</p>
                <p className="mt-1 mb-3 text-muted">{rows.length === 1 ? "The report arrives as a PDF." : `The ${rows.length} visits arrive together as one team PDF.`}</p>
                <ul className="mb-4 list-disc space-y-0.5 pl-5">{rows.map((r) => <li key={r.id}>{r.content.iroName}, {r.content.preparedBy}</li>)}</ul>
                <SendToChat ids={rows.map((r) => r.id)} repeat={rows.some((r) => r.in_chat)} name={chat.name} />
              </>
            ) : <ConnectManager chat={null} simulated={!isLive("telegram")} />}
          </section>
          <details open={!chat || undefined}>
          <summary className="link mb-4 w-fit">Other ways to send</summary>
          <ShareLink manager={manager} ids={rows.map((r) => r.id)} names={rows.map((r) => `${r.content.iroName}, ${r.content.preparedBy}`)} done={rows.every((r) => r.status === "sent")} days={SHARE_DAYS} active={[...shares]} />
          {!isLive("email") ? <p className="text-muted">Email is not connected.</p> : <>
          <h2 className="mb-3">Or send by email</h2>
          {!manager?.email ? <Note>Add your manager’s email in <Link className="link" href="/settings">Settings</Link> first.</Note> : (
            <p className="mb-4">To: <b>{manager.name}</b>, {manager.email}</p>
          )}
          <h3 className="mt-6 mb-3">{rows.length} separate PDF{rows.length === 1 ? "" : "s"}, one email each</h3>
          <ul className="panel mb-6 divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span className="min-w-0 font-medium break-all">{fileName(r.content)}</span>
                <span className="flex items-center gap-4">{r.sent && <span className="text-sm font-medium text-wait">Already sent</span>}<a className="link" href={`/api/reports/${r.id}/pdf`} target="_blank" rel="noreferrer">View PDF</a></span>
              </li>
            ))}
          </ul>
          {manager?.email && <SendForm ids={rows.map((r) => r.id)} repeat={rows.some((r) => r.sent)} name={manager.name} />}
          </>}
          </details>
        </>
      )}
    </>
  );
}
