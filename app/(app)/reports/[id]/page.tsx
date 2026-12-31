import { notFound, redirect } from "next/navigation";
import { sql } from "@/lib/db";
/** A report and its original answers are reviewed on one page. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [r] = /^[0-9a-f-]{36}$/.test(id) ? await sql<{ submission_id: string }[]>`select submission_id from reports where id = ${id}` : [];
  if (!r) notFound();
  redirect(`/submissions/${r.submission_id}`);
}
