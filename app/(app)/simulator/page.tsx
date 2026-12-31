import type { Metadata } from "next";
import Link from "next/link";
import { Phone, StartLink } from "@/components/simulator";
import { Empty, Note, PageHead } from "@/components/ui";
import { isLive, whatsappOn } from "@/lib/channels/config";
import { sql } from "@/lib/db";
import type { Button } from "@/lib/types";
export const metadata: Metadata = { title: "Simulator" };

export default async function Page({ searchParams }: { searchParams: Promise<{ member?: string; channel?: string; start?: string }> }) {
  const p = await searchParams;
  const members = await sql<{ id: string; full_name: string; whatsapp: boolean; telegram: boolean }[]>`select id, full_name, whatsapp_number is not null as whatsapp, telegram_chat_id is not null as telegram from team_members where is_active order by full_name`;
  const phones = members.flatMap((m) => (["whatsapp", "telegram"] as const).filter((c) => m[c] && !isLive(c) && (c === "telegram" || whatsappOn())).map((c) => ({ ...m, channel: c })));
  const now = phones.find((x) => x.id === p.member && x.channel === p.channel);
  const rows = now ? await sql<{ id: string; direction: "in" | "out"; body: string; buttons: Button[] | null; status: string }[]>`
    select id, direction, body, payload->'buttons' as buttons, status from (select * from messages where member_id = ${now.id} and channel = ${now.channel} and status <> 'queued' order by created_at desc, id limit 60) x
    order by created_at, (select j.id from jobs j where j.dedupe_key = 'msg:' || x.id)` : [];
  return (
    <>
      <PageHead title="Simulator" sub="Pretend to be a team member’s phone and answer the questionnaire." />
      <div className="mb-6"><Note><b>SIMULATED.</b> Nothing here reaches a real phone. This page disappears when {whatsappOn() ? "both WhatsApp and Telegram are" : "Telegram is"} live.</Note></div>
      {p.start && <StartLink token={p.start} />}
      {!phones.length ? <Empty title="No simulated phones">{whatsappOn() ? "Add a WhatsApp number or connect Telegram in" : "Connect Telegram in"}{" "} <Link className="link" href="/members">Team Members</Link>.</Empty> : (
        <div className="grid items-start gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
          <ul className="panel divide-y divide-line overflow-hidden">{phones.map((x) => <li key={x.id + x.channel}><Link href={`/simulator?member=${x.id}&channel=${x.channel}`} aria-current={x === now ? "true" : undefined} className={`block px-4 py-3 ${x === now ? "bg-brand-soft" : "hover:bg-panel"}`}><b>{x.full_name}</b><span className="block text-sm text-muted">{x.channel === "whatsapp" ? "WhatsApp" : "Telegram"}</span></Link></li>)}</ul>
          {now ? <Phone key={now.id + now.channel} memberId={now.id} channel={now.channel} name={now.full_name} messages={[...rows]} /> : <Empty title="Choose a phone" />}
        </div>
      )}
    </>
  );
}
