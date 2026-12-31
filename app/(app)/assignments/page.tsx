import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Empty, PageHead } from "@/components/ui";
import { getAssignments } from "@/lib/queries";
import { longDate } from "@/lib/time";
import { VISIT_LABEL } from "@/lib/types";
export const metadata: Metadata = { title: "Assignments" };

export default async function Assignments({ searchParams }: { searchParams: Promise<{ page?: string; open?: string }> }) {
  const p = await searchParams, only = p.open === "1";
  const page = Math.max(1, Number(p.page) || 1), size = 30;
  const rows = await getAssignments({ openOnly: only, limit: size + 1, offset: (page - 1) * size });
  return (
    <>
      <PageHead title={only ? "Not finished yet" : "Assignments"} back={only ? { href: "/assignments", label: "All assignments" } : undefined}><Link className="btn btn-primary" href="/assignments/new?type=new_iro">New IRO</Link><Link className="btn" href="/assignments/new?type=follow_up">Follow-up</Link></PageHead>
      {rows.length === 0 ? <Empty title={only ? "Everything is finished" : "No assignments yet"}>{only ? "All reports were sent to your manager." : "Create the first one to send the questionnaires."}</Empty> : (
        <ul className="panel divide-y divide-line">
          {rows.slice(0, size).map((a) => {
            const done = a.members.filter((m) => m.status === "submitted").length, excused = a.members.filter((m) => m.status === "excused").length;
            return (
              <li key={a.id}>
                <Link href={`/assignments/${a.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3.5 hover:bg-panel">
                  <span className="min-w-36 font-semibold">{longDate(a.assignment_date)}</span><span className="min-w-24">{VISIT_LABEL[a.visit_type]}</span>
                  <span className="min-w-48 flex-1 text-muted">{a.members.map((m) => m.full_name).join(", ")}</span>
                  <Badge tone={a.completed_at ? "good" : "wait"}>{done} of {a.members.length} received{excused ? `, ${excused} excused` : ""}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={page} more={rows.length > size} href={(n) => `/assignments?page=${n}${only ? "&open=1" : ""}`} />
    </>
  );
}
function Pager({ page, more, href }: { page: number; more: boolean; href: (p: number) => string }) {
  if (page === 1 && !more) return null;
  return <div className="mt-4 flex justify-between">{page > 1 ? <Link className="btn" href={href(page - 1)}>Newer</Link> : <span />}{more && <Link className="btn" href={href(page + 1)}>Older</Link>}</div>;
}
