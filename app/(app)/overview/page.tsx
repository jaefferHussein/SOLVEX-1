import type { Metadata } from "next";
import Link from "next/link";
import { sendOverview } from "@/app/actions";
import { ActionButton } from "@/components/client";
import { ColumnChart } from "@/components/column-chart";
import { Empty, PageHead, Simulated } from "@/components/ui";
import { isLive } from "@/lib/channels/config";
import { getManagerChat } from "@/lib/manager";
import { asPeriod, axisTop, compact, getOverview, num, PERIODS, SERIES, type Period } from "@/lib/overview";
import { longDate } from "@/lib/time";
export const metadata: Metadata = { title: "Overall report" };

export default async function Page({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const period = asPeriod((await searchParams).period);
  const [o, chat] = await Promise.all([getOverview(period), getManagerChat()]);
  const unit = { day: "day", week: "week", month: "month" }[o.unit];
  return (
    <>
      <PageHead title="Overall report" sub={o.range}>
        {o.iros > 0 && <a className="btn" href={`/api/overview/pdf?period=${period}`} target="_blank" rel="noreferrer">Open PDF</a>}
        {o.iros > 0 && chat && <ActionButton className="btn btn-primary" action={sendOverview.bind(null, period)} confirm={`Send this overall report to ${chat.name} in Telegram?`}>Send to {chat.name}</ActionButton>}
      </PageHead>
      <nav aria-label="Period" className="mb-6 flex flex-wrap items-center gap-2">
        {(Object.entries(PERIODS) as [Period, string][]).map(([k, label]) => <Link key={k} href={k === "all" ? "/overview" : `/overview?period=${k}`} aria-current={k === period ? "true" : undefined} className={`btn btn-small ${k === period ? "btn-primary" : ""}`}>{label}</Link>)}
        {chat && !isLive("telegram") && <Simulated />}
      </nav>
      {o.waiting > 0 && <p className="mb-6 text-wait">{o.waiting === 1 ? "1 report is" : `${o.waiting} reports are`} not approved yet, so {o.waiting === 1 ? "it is" : "they are"} not counted here. <Link className="link" href="/reports">Open reports</Link></p>}
      {o.iros === 0 ? <Empty title="No approved reports in this period">Totals and graphs appear here as soon as you approve a report.</Empty> : (
        <>
          <dl className="panel mb-6 grid grid-cols-2 gap-x-6 gap-y-5 p-5 md:grid-cols-3 lg:grid-cols-5">
            {[
              ["Transaction value", `${num(o.amount)} birr`], ["Transactions", num(o.transactions)], ["IROs visited", `${o.iros}${o.visits !== o.iros ? `, ${o.visits} visits` : ""}`],
              ["Using Afropay", o.using.known ? `${o.using.yes} of ${o.using.known} IROs` : "Not known"], ["Average rating", o.rating === null ? "Not known" : `${o.rating.toFixed(1)} of 5`],
            ].map(([l, v]) => <div key={l}><dt className="hint">{l}</dt><dd className="text-xl leading-snug font-bold break-words">{v}</dd></div>)}
          </dl>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            {SERIES.map(([key, title, of], i) => {
              const top = axisTop(Math.max(...o.buckets.map((b) => b[key])));
              return <div key={key} className={i ? "" : "lg:col-span-2"}><ColumnChart title={`${title} per ${unit}`} unit={of} top={top} ticks={[0, top / 2, top].map(compact)} points={o.buckets.map((b) => ({ label: b.label, full: b.full, value: b[key] }))} /></div>;
            })}
          </div>
          <details className="mb-8"><summary className="link w-fit">Show the numbers per {unit}</summary>
            <Table head={[unit[0]!.toUpperCase() + unit.slice(1), "IROs visited", "Transactions", "Value (birr)"]} rows={o.buckets.filter((b) => b.iros).map((b) => [b.full, num(b.iros), num(b.transactions), num(b.amount)])} />
          </details>
          <h2 className="mb-3">Every IRO</h2>
          <Table head={["IRO", "Value (birr)", "Transactions", "Visits", "Rating", "Last visit"]}
            rows={o.byIro.map((i) => [<Link key={i.id} className="link" href={`/iros/${i.id}`}>{i.name}</Link>, i.amount === null ? "Not reported" : num(i.amount), i.transactions === null ? "Not reported" : num(i.transactions), num(i.visits), i.rating === null ? "Not rated" : i.rating.toFixed(1), longDate(i.last)])} />
          <p className="hint mt-3 max-w-prose">Only approved reports are counted. When two people report the same IRO, its transactions are counted once.</p>
        </>
      )}
    </>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="panel mt-3 overflow-x-auto">
      <table className="w-full text-left">
        <thead><tr className="border-b border-line">{head.map((h, i) => <th key={h} scope="col" className={`px-4 py-3 text-sm font-semibold whitespace-nowrap text-muted ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">{rows.map((r, n) => <tr key={n}>{r.map((c, i) => <td key={i} className={`px-4 py-3 ${i ? "text-right whitespace-nowrap" : "min-w-36"}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
