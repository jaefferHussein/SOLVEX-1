"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReportListRow } from "@/lib/queries";
import { dateTime, longDate } from "@/lib/time";
import { VISIT_LABEL } from "@/lib/types";
import { DeleteReports } from "./delete-reports";
import { Badge, Empty, ReportBadge } from "./ui";

const SENDABLE = ["approved", "sent", "sending_failed"];

/** Every report, grouped by day. Approved ones can be ticked and sent together. */
export function ReportsTable({ rows, empty }: { rows: ReportListRow[]; empty?: string }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const router = useRouter();
  if (!rows.length) return <Empty title={empty ?? "No reports yet"}>{!empty && "Reports are written when the team has submitted."}</Empty>;
  const days = Map.groupBy(rows, (r) => r.date);
  const ready = rows.filter((r) => picked.has(r.id) && SENDABLE.includes(r.status));
  const chosen = rows.filter((r) => picked.has(r.id));
  const unsent = rows.filter((r) => r.status === "approved");
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });
  return (
    <>
      <div className="mb-4 flex min-h-11 flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={!ready.length} onClick={() => router.push(`/reports/send?ids=${ready.map((r) => r.id).join(",")}`)}>Send to manager{ready.length ? ` (${ready.length})` : ""}</button>
        {unsent.length > 0 && <button className="btn" onClick={() => setPicked(new Set(unsent.map((r) => r.id)))}>Select approved ({unsent.length})</button>}
        {chosen.length > 0 && <DeleteReports ids={chosen.map((r) => r.id)} names={chosen.map((r) => `${r.iro_name}, ${r.full_name}, ${longDate(r.date)}`)} label={`Delete (${chosen.length})`} onDone={() => setPicked(new Set())} />}
        {chosen.length > ready.length ? <span className="hint">Only approved reports can be sent.</span> : !chosen.length && <span className="hint">Tick reports to send or delete them.</span>}
      </div>
      {[...days].map(([date, list]) => (
        <section key={date} className="mb-8">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-3">
            <h2>{longDate(date)}: {list.length} report{list.length === 1 ? "" : "s"}</h2>
            <Link className="link text-sm" href={`/reports/day/${date}`}>Day overview</Link>
          </div>
          <ul className="panel divide-y divide-line">
            {list.map((r) => {
              return (
                <li key={r.id} className="flex items-center gap-1 pr-4 hover:bg-panel">
                  <label className="grid size-12 shrink-0 place-items-center"><input type="checkbox" className="size-4.5" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.full_name}'s report`} /></label>
                  <Link href={`/reports/${r.id}`} className="grid min-w-0 flex-1 gap-x-5 py-3 sm:grid-cols-[1fr_1.4fr_6rem] lg:grid-cols-[10rem_1fr_6rem_10rem]">
                    <span className="font-semibold">{r.full_name}</span>
                    <span className="min-w-0 truncate">{r.iro_name}<span className="text-muted">{r.location ? `, ${r.location}` : ""}</span></span>
                    <span className="text-muted">{VISIT_LABEL[r.visit_type]}</span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><ReportBadge status={r.status} />{!["matched", "confirmed"].includes(r.match_status) && <Badge tone="wait">Confirm IRO</Badge>}{r.sent_at && <span className="hint">{dateTime(r.sent_at)}</span>}</span>
                  </Link>
                  <a className="link hidden px-2 text-sm sm:block" href={`/api/reports/${r.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
