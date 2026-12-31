import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { generateEarly } from "@/app/actions";
import { MemberStatusList, StatusBanner } from "@/components/assignment";
import { CancelVisit } from "@/components/hide-reminder";
import { ActionButton } from "@/components/client";
import { Badge, PageHead, ReportBadge } from "@/components/ui";
import { sql } from "@/lib/db";
import { getAssignments } from "@/lib/queries";
import { longDate } from "@/lib/time";
import { VISIT_LABEL, type ReportStatus } from "@/lib/types";
export const metadata: Metadata = { title: "Assignment" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ start?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [a] = await getAssignments({ id });
  if (!a) notFound();
  const own = a.members.find((m) => m.internal);
  if ((await searchParams).start && own) redirect(`/my-report/${own.id}`);
  const visits = await sql<{ field_visit_id: string | null; iro: string; people: string[]; subs: { id: string; name: string; status: ReportStatus | null; match: string }[] }[]>`
    select s.field_visit_id, coalesce(max(i.name) || case when max(i.location) <> '' then ', ' || max(i.location) else '' end, 'Not identified yet') as iro, array_agg(t.full_name order by t.full_name) as people,
      json_agg(json_build_object('id', s.id, 'name', t.full_name, 'status', r.status, 'match', s.match_status) order by t.full_name) as subs
    from submissions s join assignment_members am on am.id = s.assignment_member_id join team_members t on t.id = am.member_id left join iros i on i.id = s.iro_id left join reports r on r.submission_id = s.id
    where am.assignment_id = ${id} and s.submitted_at is not null group by s.field_visit_id, case when s.field_visit_id is null then s.id end`;
  return (
    <>
      <PageHead title={`${VISIT_LABEL[a.visit_type]}, ${longDate(a.assignment_date)}`} back={{ href: "/assignments", label: "All assignments" }} />
      <div className="mb-8"><StatusBanner a={a} showTitle={false} /></div>
      <h2 className="mb-3">Team</h2>
      <MemberStatusList a={a} />
      {!a.completed_at && <div className="mt-4"><CancelVisit id={a.id} waiting={a.members.filter((m) => !["submitted", "excused"].includes(m.status)).map((m) => m.full_name)} received={visits.reduce((n, v) => n + v.subs.length, 0)} /></div>}
      {visits.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3">Locations visited</h2>
          <ul className="panel divide-y divide-line">
            {visits.map((v) => (
              <li key={v.subs[0]!.id} className="px-5 py-4">
                <p className="font-semibold">{v.iro}</p>
                {v.people.length > 1 && <p className="text-muted">{v.people.join(" and ")} visited the same location. Each has a separate report.</p>}
                <ul className="mt-2 space-y-2">
                  {v.subs.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center gap-3">
                      <Link className="link" href={`/submissions/${s.id}`}>{s.name}’s report</Link>
                      {s.status ? <ReportBadge status={s.status} /> : <ActionButton className="btn btn-small" action={generateEarly.bind(null, s.id)}>Generate report now</ActionButton>}
                      {!["matched", "confirmed"].includes(s.match) && <Badge tone="wait">Confirm IRO</Badge>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
