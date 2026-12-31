import type { Metadata } from "next";
import { NewAssignmentForm } from "@/components/new-assignment";
import { isLive, whatsappOn } from "@/lib/channels/config";
import { requireAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { longDate, today } from "@/lib/time";
export const metadata: Metadata = { title: "New assignment" };

export default async function Page({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const visitType = (await searchParams).type === "follow_up" ? "follow_up" : "new_iro";
  const admin = await requireAdmin();
  const [members, iros] = await Promise.all([
    sql<{ id: string; full_name: string; is_self: boolean; whatsapp: boolean; has_number: boolean; telegram: boolean; preferred: "whatsapp" | "telegram" | null; is_available: boolean }[]>`
      select id, full_name, profile_id is not distinct from ${admin.id}::uuid as is_self, (${whatsappOn()}::boolean and whatsapp_number is not null and whatsapp_consent_at is not null) as whatsapp, whatsapp_number is not null as has_number,
        telegram_chat_id is not null as telegram, preferred_channel as preferred, is_available
      from team_members where is_active order by profile_id nulls last, full_name`,
    sql<{ id: string; name: string; location: string }[]>`select id, name, location from iros where merged_into is null order by name`,
  ]);
  return <NewAssignmentForm key={visitType} visitType={visitType} members={[...members]} iros={[...iros]} day={longDate(today())} whatsapp={whatsappOn()} simulated={{ whatsapp: !isLive("whatsapp"), telegram: !isLive("telegram") }} />;
}
