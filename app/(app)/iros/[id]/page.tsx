import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { IroEditor } from "@/components/iro-form";
import { Badge, Empty, PageHead, ReportBadge } from "@/components/ui";
import { sql } from "@/lib/db";
import { openProblems } from "@/lib/questionnaire";
import { longDate } from "@/lib/time";
import { VISIT_LABEL, type ReportStatus, type VisitType } from "@/lib/types";
export const metadata: Metadata = { title: "IRO" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [i] = /^[0-9a-f-]{36}$/.test(id) ? await sql<{ id: string; name: string; location: string; branch_type: string | null; owner_name: string | null; service_points: number | null; clerks: number | null; is_confirmed: boolean; merged_into: string | null }[]>`select * from iros where id = ${id}` : [];
  if (!i) notFound();
  if (i.merged_into) redirect(`/iros/${i.merged_into}`);
  const [others, aliases, visits, problems] = await Promise.all([
    sql<{ id: string; name: string; location: string }[]>`select id, name, location from iros where merged_into is null and id <> ${id} order by name`,
    sql<{ alias: string }[]>`select alias from iro_aliases where iro_id = ${id} order by alias`,
    sql<{ id: string; date: string; visit_type: VisitType; full_name: string; status: ReportStatus | null }[]>`
      select s.id, a.assignment_date as date, a.visit_type, t.full_name, r.status from submissions s join assignment_members am on am.id = s.assignment_member_id join assignments a on a.id = am.assignment_id
      join team_members t on t.id = am.member_id left join reports r on r.submission_id = s.id where s.iro_id = ${id} and s.submitted_at is not null order by a.assignment_date desc, t.full_name`,
    openProblems(sql, id),
  ]);
  return (
    <>
      <PageHead title={i.name} sub={<span className="flex flex-wrap items-center gap-3">{i.location || "No location"}{i.is_confirmed ? <Badge tone="good">Confirmed</Badge> : <Badge tone="wait">Unconfirmed</Badge>}</span>} back={{ href: "/iros", label: "All IROs" }} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          <dl className="panel grid grid-cols-2 gap-4 p-5 sm:grid-cols-3">
            {[["Service points", i.service_points ?? "Not known"], ["Clerks", i.clerks ?? "Not known"], ["Owner", i.owner_name ?? "Not known"]].map(([l, v]) => <div key={l}><dt className="hint">{l}</dt><dd className="font-semibold">{v}</dd></div>)}
            <div className="col-span-full"><dt className="hint">Last reported problem</dt><dd className={problems ? "font-medium text-wait" : ""}>{problems ?? "None reported"}</dd></div>
            {aliases.length > 0 && <div className="col-span-full"><dt className="hint">Also known as</dt><dd>{aliases.map((a) => a.alias).join(", ")}</dd></div>}
          </dl>
          <section><h2 className="mb-3">Visits and reports</h2>
            {!visits.length ? <Empty title="No visits yet" /> : <ul className="panel divide-y divide-line">{visits.map((v) => <li key={v.id}><Link href={`/submissions/${v.id}`} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-5 py-3.5 hover:bg-panel"><span className="min-w-40 font-semibold">{longDate(v.date)}</span><span className="flex-1">{v.full_name}</span><span className="text-muted">{VISIT_LABEL[v.visit_type]}</span>{v.status && <ReportBadge status={v.status} />}</Link></li>)}</ul>}
          </section>
        </div>
        <IroEditor key={i.name + i.location + i.branch_type} id={id} initial={{ name: i.name, location: i.location, branch_type: i.branch_type, owner_name: i.owner_name ?? "" }} others={[...others]} />
      </div>
    </>
  );
}
