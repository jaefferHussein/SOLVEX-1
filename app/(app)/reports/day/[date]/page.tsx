import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Empty, PageHead, ReportBadge } from "@/components/ui";
import { sql } from "@/lib/db";
import { effectiveAnswers, loadSubmission } from "@/lib/report";
import { isNone } from "@/lib/questionnaire";
import { longDate } from "@/lib/time";
import { VISIT_LABEL, type ReportStatus } from "@/lib/types";
export const metadata: Metadata = { title: "Day overview" };

export default async function Page({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) notFound();
  const subs = await sql<{ id: string; status: ReportStatus | null; field_visit_id: string | null }[]>`
    select s.id, r.status, s.field_visit_id from submissions s join assignment_members am on am.id = s.assignment_member_id join assignments a on a.id = am.assignment_id left join reports r on r.submission_id = s.id
    where a.assignment_date = ${date} and s.submitted_at is not null order by s.submitted_at`;
  const rows = await Promise.all(subs.map(async (s) => {
    const d = (await loadSubmission(sql, s.id))!;
    const a = effectiveAnswers(d);
    const n = (k: string) => Number(a.get(k)?.value ?? 0);
    const problems = a.get("problems")?.value as string | null | undefined;
    return { ...s, d, trained: n("people_trained"), tx: n("transactions_count"), birr: n("transactions_total"), problems: problems && !isNone(problems) ? problems : null, trainedAsked: d.questions.some((q) => q.key === "people_trained"), counted: d.questions.some((q) => q.key === "transactions_count"),
      inUse: a.get("afropay_in_use")?.value as boolean | null | undefined, rating: Number(a.get("rating")?.value ?? 0) };
  }));
  const sum = (k: "trained" | "tx" | "birr") => rows.reduce((t, r) => t + r[k], 0).toLocaleString("en-US");
  const counted = rows.some((r) => r.counted), rated = rows.filter((r) => r.rating);
  const shared = counted && rows.length !== new Set(rows.map((r) => r.field_visit_id ?? r.id)).size;
  return (
    <>
      <PageHead title={`Day overview, ${longDate(date)}`} sub="For you only. It is never sent and does not replace the individual reports." back={{ href: "/reports", label: "All reports" }} />
      {!rows.length ? <Empty title="No submitted reports on this day" /> : (
        <>
          <dl className="panel mb-3 flex flex-wrap gap-x-10 gap-y-4 px-6 py-4">
            {[["People reporting", new Set(rows.map((r) => r.d.full_name)).size], ["Locations", new Set(rows.map((r) => r.field_visit_id ?? r.id)).size], ...(rows.some((r) => r.trainedAsked) ? [["People trained", sum("trained")]] : []), ...(counted ? [["Transactions", sum("tx")], ["Total birr", sum("birr")]] : []),
              ...(rated.length ? [["Average rating", `${(rated.reduce((t, r) => t + r.rating, 0) / rated.length).toFixed(1)} of 5`]] : [])].map(([l, v]) => (
              <div key={l}><dt className="hint">{l}</dt><dd className="text-lg font-bold">{v}</dd></div>
            ))}
          </dl>
          {shared && <p className="hint mb-6">Some people visited the same location, so transactions may be counted twice.</p>}
          <ul className="panel mt-6 divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Link className="link" href={`/submissions/${r.id}`}>{r.d.full_name}: {r.d.iro_name ?? "IRO not confirmed"}</Link>
                  <span className="text-muted">{r.d.iro_location}</span><span className="text-muted">{VISIT_LABEL[r.d.visit_type]}</span>{r.status && <ReportBadge status={r.status} />}
                </div>
                <p className="mt-1">{r.trainedAsked ? `Trained ${r.trained}. Transactions ${r.tx}${r.birr ? `, ${r.birr.toLocaleString("en-US")} birr` : ""}.`
                  : [typeof r.inUse === "boolean" && `Using Afropay: ${r.inUse ? "Yes" : "No"}.`, r.inUse && r.counted && `Transactions ${r.tx}, ${r.birr.toLocaleString("en-US")} birr.`, r.rating > 0 && `Rating ${r.rating} of 5.`].filter(Boolean).join(" ")}</p>
                <p className={r.problems ? "text-wait" : "text-muted"}>{r.problems ? `Problems: ${r.problems}` : "No problems reported."}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
