import Link from "next/link";
import { finishFor, remindEveryone, remindMember } from "@/app/actions";
import type { AssignmentCard } from "@/lib/queries";
import { ago, longDate } from "@/lib/time";
import { CHANNEL_LABEL, VISIT_LABEL } from "@/lib/types";
import { ActionButton } from "./client";
import { ExcuseButton } from "./excuse";
import { MemberBadge, Simulated } from "./ui";

const DONE = ["submitted", "excused"];

/** The one place that says whether everyone has reported. It only reads real submission states. */
export function StatusBanner({ a, showTitle = true, close }: { a: AssignmentCard; showTitle?: boolean; close?: React.ReactNode }) {
  const total = a.members.length;
  const received = a.members.filter((m) => m.status === "submitted").length;
  const excused = a.members.filter((m) => m.status === "excused").length;
  const pending = a.members.filter((m) => !DONE.includes(m.status));
  const what = `${VISIT_LABEL[a.visit_type]}, ${longDate(a.assignment_date)}`;
  const own = pending.find((m) => m.internal);

  if (pending.length) {
    return (
      <section className={`relative rounded-xl border border-wait-line bg-wait-soft p-5 ${close ? "pr-14" : ""}`}>
        {close}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-xl text-wait">Reports still pending</h2>
            <p className="mt-0.5">{received} of {total} received{excused ? `, ${excused} excused` : ""}. Waiting for {pending.map((m) => m.full_name).join(", ")}.</p>
            {showTitle && <Link href={`/assignments/${a.id}`} className="link">{what}</Link>}
          </div>
          <div className="flex flex-wrap gap-2">
            {own && <Link href={`/my-report/${own.id}`} className="btn btn-primary">Continue my report</Link>}
            {pending.some((m) => !m.internal) && <ActionButton action={remindEveryone.bind(null, a.id)}>Remind all pending</ActionButton>}
          </div>
        </div>
      </section>
    );
  }
  if (!received) {
    return <section className="panel p-5"><h2>Nobody reported</h2><p className="text-muted">Everyone in this assignment was excused. {showTitle && <Link href={`/assignments/${a.id}`} className="link">{what}</Link>}</p></section>;
  }
  const count = (s: string) => a.reports.filter((r) => r.status === s).length;
  const writing = count("generating"), sent = count("sent"), all = a.reports.length;
  const approved = a.reports.filter((r) => r.status === "approved");
  const toSend = !writing && !count("ready") && approved.length > 0;
  const text =
    writing ? `Your reports are being prepared. ${all - writing} of ${all} ready.`
    : sent === all ? "All reports were sent to your manager."
    : count("ready") ? "Your reports are ready for review."
    : approved.length ? `${approved.length} approved, ready to send to your manager.` : "Your reports are ready for review.";
  return (
    <section className={`relative rounded-xl border border-good-line bg-good-soft p-5 ${close ? "pr-14" : ""}`}>
      {close}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl text-good">{excused ? `${received} of ${total} reports received, ${excused} excused` : "All team reports received"}</h2>
          <p className="mt-0.5">{excused ? "Everyone who could report has submitted." : "All assigned team members have submitted their field reports."} {text}</p>
          {showTitle && <Link href={`/assignments/${a.id}`} className="link">{what}</Link>}
        </div>
        {toSend ? <Link href={`/reports/send?ids=${approved.map((r) => r.id).join(",")}`} className="btn btn-primary">Send to manager</Link> : all > writing && <Link href={`/assignments/${a.id}/review`} className={`btn ${sent === all ? "" : "btn-primary"}`}>{sent === all ? "View reports" : "Review, approve and send"}</Link>}
      </div>
    </section>
  );
}

const MESSAGE: Record<string, string> = { queued: "waiting to send", sent: "sent", delivered: "delivered", read: "read", failed: "failed" };

export function MemberStatusList({ a }: { a: AssignmentCard }) {
  return (
    <ul className="panel divide-y divide-line">
      {a.members.map((m) => {
        const open = !DONE.includes(m.status);
        return (
          <li key={m.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
            <div className="min-w-52 flex-1">
              <p className="font-semibold">{m.full_name}{m.internal && <span className="font-normal text-muted"> (you)</span>}</p>
              <p className="hint">{m.iros ?? "Location pending"}</p>
            </div>
            <div className="min-w-52 flex-1 text-sm">
              <p>{m.channels.map((c) => CHANNEL_LABEL[c]).join(" and ")}</p>
              {m.last_message && (
                <p className={m.last_message.status === "failed" ? "text-bad" : "text-muted"}>
                  Last message {MESSAGE[m.last_message.status]}{m.last_message.error ? `: ${m.last_message.error}` : ""} {m.last_message.simulated && <Simulated />}
                </p>
              )}
              {open && <p className="text-muted">Assigned {ago(a.created_at)}</p>}
              {m.excused_reason && <p className="text-muted">Reason: {m.excused_reason}</p>}
            </div>
            <MemberBadge status={m.status} internal={m.internal} />
            {open && (
              <div className="flex flex-wrap gap-2">
                {m.internal
                  ? <Link href={`/my-report/${m.id}`} className="btn btn-small btn-primary">{m.status === "not_sent" ? "Start my report" : "Continue my report"}</Link>
                  : <ActionButton className="btn btn-small" action={remindMember.bind(null, m.id)}>Send reminder</ActionButton>}
                {m.has_submitted
                  ? <ActionButton className="btn btn-small" action={finishFor.bind(null, m.id)} confirm={`Mark ${m.full_name} as finished? Use this when there are no more locations to report.`}>Mark as finished</ActionButton>
                  : <ExcuseButton amId={m.id} name={m.full_name} />}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
