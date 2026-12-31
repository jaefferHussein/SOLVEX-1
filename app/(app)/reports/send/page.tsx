import type { Metadata } from "next";
import Link from "next/link";
import { SendForm, ShareLink } from "@/components/send-form";
import { Empty, Note, PageHead } from "@/components/ui";
import { isLive } from "@/lib/channels/config";
import { sql } from "@/lib/db";
import { getManager } from "@/lib/deliver";
import { activeShares, SHARE_DAYS } from "@/lib/share";
import { fileName, type ReportContent } from "@/lib/report";
export const metadata: Metadata = { title: "Send to manager" };

export default async function Page({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  const ids = ((await searchParams).ids ?? "").split(",").filter((v) => /^[0-9a-f-]{36}$/.test(v)).slice(0, 50);
  const manager = await getManager();
  const rows = ids.length ? await sql<{ id: string; status: string; content: ReportContent; sent: boolean }[]>`
    select r.id, r.status, v.content, exists (select 1 from report_deliveries d where d.report_id = r.id and d.version = r.approved_version and d.recipient = ${manager?.email ?? ""} and d.status in ('queued', 'sent')) as sent
    from reports r join report_versions v on v.report_id = r.id and v.version = r.approved_version where r.id = any(${ids}::uuid[]) and r.status in ('approved', 'sent', 'sending_failed') order by v.content->>'date', v.content->>'preparedBy'` : [];
  const shares = rows.length ? await activeShares(rows.map((r) => r.id)) : [];
  return (
    <>
      <PageHead title="Send to manager" back={{ href: "/reports", label: "All reports" }} />
      {!rows.length ? <Empty title="No approved reports selected">Go back to <Link className="link" href="/reports">Reports</Link> and select approved ones.</Empty> : (
        <>
          <ShareLink manager={manager} ids={rows.map((r) => r.id)} names={rows.map((r) => `${r.content.iroName}, ${r.content.preparedBy}`)} done={rows.every((r) => r.status === "sent")} days={SHARE_DAYS} active={[...shares]} />
          {!isLive("email") ? <p className="text-muted">Email is not connected, so the link is the way to send reports.</p> : <>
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
        </>
      )}
    </>
  );
}
