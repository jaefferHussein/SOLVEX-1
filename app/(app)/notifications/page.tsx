import type { Metadata } from "next";
import Link from "next/link";
import { markRead } from "@/app/actions";
import { ActionButton } from "@/components/client";
import { Empty, PageHead } from "@/components/ui";
import { sql } from "@/lib/db";
import { NOTIFICATION_LABEL, type NotificationKind } from "@/lib/notify";
import { ago, dateTime } from "@/lib/time";
export const metadata: Metadata = { title: "Notifications" };

export default async function Page() {
  const rows = await sql<{ id: string; kind: NotificationKind; title: string; body: string; href: string; read_at: Date | null; updated_at: Date }[]>`select * from notifications order by updated_at desc limit 100`;
  return (
    <>
      <PageHead title="Notifications">{rows.some((r) => !r.read_at) && <ActionButton action={markRead.bind(null, "all")}>Mark all as read</ActionButton>}</PageHead>
      {!rows.length ? <Empty title="No notifications yet">You will see submissions, finished reports and delivery problems here.</Empty> : (
        <ul className="panel divide-y divide-line">
          {rows.map((n) => (
            <li key={n.id} className={`flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-4 ${n.read_at ? "" : "bg-brand-soft/60"}`}>
              <div className="min-w-0 flex-1 basis-72">
                <Link href={n.href} className={`hover:underline ${n.read_at ? "" : "font-bold"}`}>{n.title}</Link>
                {n.body && <p className="break-words text-muted">{n.body}</p>}
                <p className="hint mt-0.5">{NOTIFICATION_LABEL[n.kind]}, <time dateTime={new Date(n.updated_at).toISOString()} title={dateTime(n.updated_at)}>{ago(n.updated_at)}</time></p>
              </div>
              {!n.read_at && <ActionButton className="btn btn-small" action={markRead.bind(null, n.id)}>Mark as read</ActionButton>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
