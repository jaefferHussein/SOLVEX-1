import Link from "next/link";
import { ChevronRight, MapPinPlus, RotateCcw } from "lucide-react";
import { MemberStatusList, StatusBanner } from "@/components/assignment";
import { HideReminder } from "@/components/hide-reminder";
import { sql } from "@/lib/db";
import { getAssignments } from "@/lib/queries";
import { longDate, today } from "@/lib/time";

/** Only work that is not finished. A visit leaves this page the moment its reports are sent, and stays until then. */
export default async function Home() {
  const [all, [hidden]] = await Promise.all([getAssignments({ openOnly: true, limit: 50 }), sql<{ value: Record<string, string> }[]>`select value from settings where key = 'hidden_reminders'`]);
  const phase = (a: (typeof all)[number]) => (a.completed_at ? "done" : "pending");
  const open = all.filter((a) => hidden?.value[a.id] !== phase(a));
  return (
    <>
      <header className="mb-8">
        <h1>Today, {longDate(today())}</h1>
        <p className="mt-1 text-muted">Daily Rollout Reports for DHL IROs</p>
      </header>
      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        <Start type="new_iro" title="New IRO visit" text="The first visit to a place" icon={<MapPinPlus size={26} aria-hidden />} primary />
        <Start type="follow_up" title="Follow-up visit" text="Going back to a place" icon={<RotateCcw size={24} aria-hidden />} />
      </div>
      {open.length === 0 ? <p className="text-muted">Nothing is waiting. Choose a visit above to send the questions to your team.</p> : (
        <div className="space-y-6">{open.map((a) => <div key={a.id} className="space-y-3"><StatusBanner a={a} close={<HideReminder id={a.id} phase={phase(a)} waiting={a.members.filter((m) => !["submitted", "excused"].includes(m.status)).map((m) => m.full_name)} received={a.reports.length || a.members.filter((m) => m.has_submitted).length} />} />{!a.completed_at && <MemberStatusList a={a} />}</div>)}</div>
      )}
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
