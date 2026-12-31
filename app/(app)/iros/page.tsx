import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Empty, PageHead } from "@/components/ui";
import { sql } from "@/lib/db";
import { longDate } from "@/lib/time";
import { BRANCH_LABEL } from "@/lib/types";
export const metadata: Metadata = { title: "IROs" };

export default async function Page() {
  const rows = await sql<{ id: string; name: string; location: string; branch_type: string | null; is_confirmed: boolean; visits: number; last: string | null }[]>`
    select i.id, i.name, i.location, i.branch_type, i.is_confirmed, count(v.id)::int as visits, max(v.visit_date) as last from iros i left join field_visits v on v.iro_id = i.id
    where i.merged_into is null group by i.id order by i.is_confirmed, i.name`;
  return (
    <>
      <PageHead title="IROs" sub="This list grows by itself from the team’s reports." />
      {!rows.length ? <Empty title="No IROs yet">They appear when the first report is submitted.</Empty> : (
        <ul className="panel divide-y divide-line">
          {rows.map((r) => (
            <li key={r.id}><Link href={`/iros/${r.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3.5 hover:bg-panel">
              <span className="min-w-52 flex-1"><b>{r.name}</b><span className="block text-muted">{r.location || "No location"}</span></span>
              <span className="min-w-28">{BRANCH_LABEL[r.branch_type ?? ""] ?? "Type not known"}</span>
              <span className="min-w-44 text-muted">{r.visits} visit{r.visits === 1 ? "" : "s"}{r.last ? `, last ${longDate(r.last)}` : ""}</span>
              {r.is_confirmed ? <Badge tone="good">Confirmed</Badge> : <Badge tone="wait">Unconfirmed</Badge>}
            </Link></li>
          ))}
        </ul>
      )}
    </>
  );
}
