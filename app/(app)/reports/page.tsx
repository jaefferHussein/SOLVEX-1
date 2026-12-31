import type { Metadata } from "next";
import Link from "next/link";
import { ReportsTable } from "@/components/reports-table";
import { PageHead } from "@/components/ui";
import { sql } from "@/lib/db";
import { listReports, type ReportFilter } from "@/lib/queries";
import { REPORT_LABEL } from "@/lib/types";
export const metadata: Metadata = { title: "Reports" };

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const p = await searchParams;
  const f: ReportFilter = { q: p.q?.trim(), from: p.from, to: p.to, member: p.member, iro: p.iro, visit: p.visit, status: p.status };
  const page = Math.max(1, Number(p.page) || 1), size = 100;
  const [rows, members, iros] = await Promise.all([
    listReports(f, size + 1, (page - 1) * size),
    sql<{ id: string; full_name: string }[]>`select id, full_name from team_members order by full_name`,
    sql<{ id: string; name: string }[]>`select id, name from iros where merged_into is null order by name`,
  ]);
  const filtered = Object.values(f).some(Boolean);
  const more = Object.values({ ...f, q: "" }).some(Boolean);
  const href = (n: number) => `/reports?${new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v) as [string, string][]), page: String(n) })}`;
  return (
    <>
      <PageHead title="Reports" sub="Every report, old and new." />
      <form className="panel mb-6 p-4" key={JSON.stringify(f)}>
        <div className="flex gap-2">
          <input className="field" type="search" name="q" defaultValue={f.q} placeholder="Search by member, IRO or location" aria-label="Search reports" />
          <button className="btn btn-primary">Search</button>
        </div>
        <details className="mt-3" open={more}>
          <summary className="link w-fit text-sm">Filters</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="From"><input className="field" type="date" name="from" defaultValue={f.from} /></Field>
            <Field label="To"><input className="field" type="date" name="to" defaultValue={f.to} /></Field>
            <Field label="Status"><Select name="status" value={f.status} options={Object.entries(REPORT_LABEL)} /></Field>
            <Field label="Team member"><Select name="member" value={f.member} options={members.map((m) => [m.id, m.full_name])} /></Field>
            <Field label="IRO"><Select name="iro" value={f.iro} options={iros.map((i) => [i.id, i.name])} /></Field>
            <Field label="Visit type"><Select name="visit" value={f.visit} options={[["new_iro", "New IRO"], ["follow_up", "Follow-up"]]} /></Field>
          </div>
          <div className="mt-3 flex gap-2"><button className="btn">Apply filters</button>{filtered && <Link className="btn" href="/reports">Clear</Link>}</div>
        </details>
      </form>
      <ReportsTable rows={rows.slice(0, size)} empty={filtered ? "No reports match this search" : undefined} />
      <div className="flex justify-between">{page > 1 ? <Link className="btn" href={href(page - 1)}>Newer</Link> : <span />}{rows.length > size && <Link className="btn" href={href(page + 1)}>Older</Link>}</div>
    </>
  );
}
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label><span className="label">{label}</span>{children}</label>;
const Select = ({ name, value, options }: { name: string; value?: string; options: [string, string][] }) =>
  <select className="field" name={name} defaultValue={value ?? ""}><option value="">All</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
