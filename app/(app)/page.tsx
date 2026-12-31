import Link from "next/link";
import { MapPinPlus, RotateCcw } from "lucide-react";
import { MemberStatusList, StatusBanner } from "@/components/assignment";
import { Empty, MemberBadge, ReportBadge } from "@/components/ui";
import { getAssignments, listReports } from "@/lib/queries";
import { longDate, today } from "@/lib/time";
import { VISIT_LABEL } from "@/lib/types";

export default async function Dashboard() {
  const [open, waiting] = await Promise.all([getAssignments({ openOnly: true, limit: 10 }), listReports({ status: "ready" }, 20)]);
  const date = today();
  const todays = (await getAssignments({ limit: 20 })).filter((a) => a.assignment_date === date);
  return (
    <>
      <header className="mb-6">
        <h1 className="text-[1.75rem]">EXM GLOBAL <span aria-hidden>🤝</span> Afropay</h1>
        <p className="text-lg text-muted">Daily Rollout Reports for DHL IROs</p>
      </header>
      {open.length > 0 && <div className="mb-6 space-y-3">{open.map((a) => <StatusBanner key={a.id} a={a} />)}</div>}
      <div className="mb-10 grid gap-3 sm:grid-cols-2">
        <Link href="/assignments/new?type=new_iro" className="btn btn-primary min-h-20 text-xl"><MapPinPlus size={26} aria-hidden />NEW IRO</Link>
        <Link href="/assignments/new?type=follow_up" className="btn min-h-20 border-brand text-xl text-brand"><RotateCcw size={24} aria-hidden />FOLLOW-UP</Link>
      </div>
      <section className="mb-10">
        <h2 className="mb-3">Today, {longDate(date)}</h2>
        {todays.length === 0 ? <Empty title="No assignments yet today">Press NEW IRO or FOLLOW-UP to choose who is going out. You do not need to know the location.</Empty> : (
          <div className="space-y-6">
            {todays.map((a) => (
              <div key={a.id}>
                <h3 className="mb-2"><Link className="link" href={`/assignments/${a.id}`}>{VISIT_LABEL[a.visit_type]}</Link></h3>
                {a.completed_at ? (
                  <ul className="panel flex flex-wrap gap-x-6 gap-y-2 px-5 py-4">{a.members.map((m) => <li key={m.id} className="flex items-center gap-2">{m.full_name}<MemberBadge status={m.status} /></li>)}</ul>
                ) : <MemberStatusList a={a} />}
              </div>
            ))}
          </div>
        )}
      </section>
      <section>
        <h2 className="mb-3">Waiting for your approval</h2>
        {waiting.length === 0 ? <Empty title="Nothing to approve">Reports appear here as soon as they are written.</Empty> : (
          <ul className="panel divide-y divide-line">
            {waiting.map((r) => (
              <li key={r.id}>
                <Link href={`/reports/${r.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3.5 hover:bg-panel">
                  <span className="min-w-40 flex-1 font-semibold">{r.full_name}</span><span className="min-w-40 flex-1">{r.iro_name}</span>
                  <span className="hint">{longDate(r.date)}</span><ReportBadge status={r.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
