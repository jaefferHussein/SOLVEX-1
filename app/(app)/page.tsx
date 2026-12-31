import Link from "next/link";
import { ChevronRight, CircleCheck, MapPinPlus, RotateCcw } from "lucide-react";
import { MemberStatusList, StatusBanner } from "@/components/assignment";
import { getAssignments } from "@/lib/queries";
import { longDate, today } from "@/lib/time";
import { VISIT_LABEL } from "@/lib/types";

/** Only today. The page is empty again every morning; nothing is deleted, it moves to Assignments and Reports. */
export default async function Home() {
  const date = today();
  const [recent, open] = await Promise.all([getAssignments({ limit: 30 }), getAssignments({ openOnly: true, limit: 50 })]);
  const todays = recent.filter((a) => a.assignment_date === date);
  const older = open.filter((a) => a.assignment_date !== date).length;
  return (
    <>
      <header className="mb-8">
        <h1>Today, {longDate(date)}</h1>
        <p className="mt-1 text-muted">Daily Rollout Reports for DHL IROs</p>
      </header>
      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        <Start type="new_iro" title="New IRO visit" text="The first visit to a place" icon={<MapPinPlus size={26} aria-hidden />} primary />
        <Start type="follow_up" title="Follow-up visit" text="Going back to a place" icon={<RotateCcw size={24} aria-hidden />} />
      </div>
      {todays.length === 0 ? <p className="text-muted">Nobody is out yet today. Choose a visit above to send the questions to your team.</p> : (
        <div className="space-y-6">
          {todays.map((a) => {
            const sent = a.completed_at && a.reports.length > 0 && a.reports.every((r) => r.status === "sent");
            if (sent) {
              return <p key={a.id} className="flex items-center gap-2 text-muted"><CircleCheck size={19} className="text-good" aria-hidden /><Link className="link" href={`/assignments/${a.id}/review`}>{VISIT_LABEL[a.visit_type]}</Link> {a.reports.length === 1 ? "report" : `${a.reports.length} reports`} sent to your manager.</p>;
            }
            return <div key={a.id} className="space-y-3"><StatusBanner a={a} />{!a.completed_at && <MemberStatusList a={a} />}</div>;
          })}
        </div>
      )}
      {older > 0 && <p className="mt-10 border-t border-line pt-4 text-muted">{older === 1 ? "1 visit from an earlier day is" : `${older} visits from earlier days are`} not finished. <Link className="link" href="/assignments?open=1">View</Link></p>}
    </>
  );
}

function Start({ type, title, text, icon, primary }: { type: string; title: string; text: string; icon: React.ReactNode; primary?: boolean }) {
  return (
    <Link href={`/assignments/new?type=${type}`} className={`btn min-h-24 justify-start gap-4 px-5 text-left ${primary ? "btn-primary" : "border-brand text-brand"}`}>
      {icon}<span className="flex-1"><span className="block text-lg leading-snug">{title}</span><span className={`block font-normal ${primary ? "opacity-80" : "text-muted"}`}>{text}</span></span><ChevronRight size={20} aria-hidden />
    </Link>
  );
}
