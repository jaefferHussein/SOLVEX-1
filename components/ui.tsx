import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { REPORT_LABEL, STATUS_LABEL, type MemberStatus, type ReportStatus } from "@/lib/types";

type Tone = "neutral" | "info" | "wait" | "good" | "bad";
const TONES: Record<Tone, string> = {
  neutral: "bg-panel text-muted", info: "bg-brand-soft text-brand-deep", wait: "bg-wait-soft text-wait", good: "bg-good-soft text-good", bad: "bg-bad-soft text-bad",
};
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[0.8125rem] font-semibold whitespace-nowrap ${TONES[tone]}`}>{children}</span>;
}
const MEMBER_TONE: Record<MemberStatus, Tone> = { not_sent: "neutral", sent: "info", in_progress: "wait", submitted: "good", failed: "bad", excused: "neutral" };
const REPORT_TONE: Record<ReportStatus, Tone> = { generating: "neutral", ready: "wait", approved: "info", sent: "good", generation_failed: "bad", sending_failed: "bad" };
export const MemberBadge = ({ status, internal }: { status: MemberStatus; internal?: boolean }) =>
  <Badge tone={MEMBER_TONE[status]}>{internal && status === "not_sent" ? "Not started" : STATUS_LABEL[status]}</Badge>;
export const ReportBadge = ({ status }: { status: ReportStatus }) => <Badge tone={REPORT_TONE[status]}>{REPORT_LABEL[status]}</Badge>;
export const Simulated = () => <Badge tone="wait">SIMULATED</Badge>;

export function PageHead({ title, sub, back, children }: { title: string; sub?: React.ReactNode; back?: { href: string; label: string }; children?: React.ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {back && <Link href={back.href} className="link mb-1.5 inline-flex items-center gap-1 text-sm"><ArrowLeft size={15} aria-hidden />{back.label}</Link>}
        <h1 className="break-words">{title}</h1>
        {sub && <div className="mt-1 text-muted">{sub}</div>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}
export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="panel px-6 py-10 text-center"><p className="font-semibold">{title}</p>{children && <div className="mx-auto mt-1 max-w-prose text-muted">{children}</div>}</div>;
}
export function Note({ tone = "wait", children }: { tone?: "wait" | "good" | "bad"; children: React.ReactNode }) {
  const c = { wait: "border-wait-line bg-wait-soft", good: "border-good-line bg-good-soft", bad: "border-bad-line bg-bad-soft" }[tone];
  return <div className={`rounded-lg border px-4 py-3 ${c}`}>{children}</div>;
}
