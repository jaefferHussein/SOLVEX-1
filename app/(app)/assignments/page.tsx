import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Empty, PageHead } from "@/components/ui";
import { getAssignments } from "@/lib/queries";
import { longDate } from "@/lib/time";
import { VISIT_LABEL } from "@/lib/types";
export const metadata: Metadata = { title: "Assignments" };

export default async function Assignments({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const page = Math.max(1, Number((await searchParams).page) || 1), size = 30;
  const rows = await getAssignments({ limit: size + 1, offset: (page - 1) * size });
  return (
    <>
      <PageHead title="Assignments"><Link className="btn btn-primary" href="/assignments/new?type=new_iro">New IRO</Link><Link className="btn" href="/assignments/new?type=follow_up">Follow-up</Link></PageHead>
      {rows.length === 0 ? <Empty title="No assignments yet">Create the first one to send the questionnaires.</Empty> : (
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
      <Pager page={page} more={rows.length > size} href={(p) => `/assignments?page=${p}`} />
    </>
  );
}
function Pager({ page, more, href }: { page: number; more: boolean; href: (p: number) => string }) {
  if (page === 1 && !more) return null;
  return <div className="mt-4 flex justify-between">{page > 1 ? <Link className="btn" href={href(page - 1)}>Newer</Link> : <span />}{more && <Link className="btn" href={href(page + 1)}>Older</Link>}</div>;
}
