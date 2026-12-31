import Link from "next/link";
import { ChevronRight, MapPinPlus, RotateCcw } from "lucide-react";
import { MemberStatusList, StatusBanner } from "@/components/assignment";
import { Wordmark } from "@/components/logo";
import { MemberBadge, ReportBadge } from "@/components/ui";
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
        <h1><Wordmark className="text-[2rem] text-brand sm:text-[2.5rem]" /></h1>
        <p className="mt-1 text-lg text-muted">Daily Rollout Reports for DHL IROs</p>
      </header>
      {open.length > 0 && <div className="mb-6 space-y-3">{open.map((a) => <StatusBanner key={a.id} a={a} />)}</div>}
      <h2 className="mb-3">Send questions to your team</h2>
      <div className="mb-10 grid gap-3 sm:grid-cols-2">
        <Start type="new_iro" title="New IRO visit" text="The first visit to a place" icon={<MapPinPlus size={26} aria-hidden />} primary />
        <Start type="follow_up" title="Follow-up visit" text="Going back to a place" icon={<RotateCcw size={24} aria-hidden />} />
      </div>
      <section className="mb-10">
        <h2 className="mb-3">Today, {longDate(date)}</h2>
        {todays.length === 0 ? (
          <div className="panel px-6 py-6">
            <p className="font-semibold">Nobody is out yet today</p>
            <ol className="mt-3 max-w-prose list-decimal space-y-1.5 pl-5 text-muted marker:font-semibold marker:text-brand">
              <li>Choose a visit above and tick who is going. You do not need to know the location.</li>
              <li>They answer the questions in Telegram.</li>
              <li>You read each finished report, approve it and send your manager a link.</li>
            </ol>
          </div>
        ) : (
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
        {waiting.length === 0 ? <p className="text-muted">Nothing to approve. Reports appear here as soon as they are written.</p> : (
          <ul className="panel divide-y divide-line">
            {waiting.map((r) => (
              <li key={r.id}>
                <Link href={`/reports/${r.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3.5 hover:bg-panel">
                  <span className="min-w-40 flex-1 font-semibold">{r.full_name}</span><span className="min-w-40 flex-1">{r.iro_name}</span>
                  <span className="hint">{longDate(r.date)}</span><ReportBadge status={r.status} /><ChevronRight size={18} className="hidden text-muted sm:block" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Start({ type, title, text, icon, primary }: { type: string; title: string; text: string; icon: React.ReactNode; primary?: boolean }) {
  return (
    <Link href={`/assignments/new?type=${type}`} className={`btn min-h-24 justify-start gap-4 px-5 text-left ${primary ? "btn-primary" : "border-brand text-brand"}`}>
      {icon}<span className="flex-1"><span className="block text-lg leading-snug">{title}</span><span className={`block font-normal ${primary ? "text-brand-soft" : "text-muted"}`}>{text}</span></span><ChevronRight size={20} aria-hidden />
    </Link>
  );
}
