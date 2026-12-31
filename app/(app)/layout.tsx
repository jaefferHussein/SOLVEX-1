import { updateDatabase } from "@/app/actions";
import { ActionButton, Live, ToastProvider } from "@/components/client";
import { Nav } from "@/components/nav";
import { Note } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { simulatorEnabled } from "@/lib/channels/config";
import { sql } from "@/lib/db";
import { today, ZONE } from "@/lib/time";
import { needsUpdate } from "@/lib/setup";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const update = await needsUpdate();
  const [n] = await sql<{ unread: number }[]>`select count(*)::int as unread from notifications where read_at is null and (updated_at at time zone ${ZONE})::date = ${today()}`;
  return (
    <ToastProvider>
      <div className="lg:flex">
        <Nav unread={n!.unread} name={admin.full_name || admin.email} simulator={simulatorEnabled()} />
        <main className="mx-auto min-w-0 flex-1 px-4 pt-6 pb-28 sm:px-8 lg:max-w-6xl lg:py-10">
          {update && (
            <div className="mb-6"><Note><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold">One update is waiting</p><p>It installs the newest questions. Your reports stay as they are.</p></div><ActionButton className="btn btn-primary" action={updateDatabase}>Update now</ActionButton></div></Note></div>
          )}
          {children}
        </main>
      </div>
      <Live url={process.env.NEXT_PUBLIC_SUPABASE_URL!} apiKey={process.env.NEXT_PUBLIC_SUPABASE_KEY!} />
    </ToastProvider>
  );
}
