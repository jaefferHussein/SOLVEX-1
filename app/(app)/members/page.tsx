import type { Metadata } from "next";
import { MembersView } from "@/components/members";
import { requireAdmin } from "@/lib/auth";
import { isLive, whatsappOn } from "@/lib/channels/config";
import { sql } from "@/lib/db";
import type { MemberRow } from "@/components/members";
export const metadata: Metadata = { title: "Team Members" };

export default async function Page() {
  const admin = await requireAdmin();
  const rows = await sql<MemberRow[]>`
    select id, full_name, whatsapp_number, whatsapp_consent_at is not null as whatsapp_consent, telegram_chat_id is not null as telegram, telegram_username, preferred_channel, is_available, is_active,
      profile_id is not distinct from ${admin.id}::uuid as is_self from team_members order by is_active desc, profile_id nulls last, full_name`;
  return <MembersView rows={[...rows]} telegramSimulated={!isLive("telegram")} whatsapp={whatsappOn()} />;
}
