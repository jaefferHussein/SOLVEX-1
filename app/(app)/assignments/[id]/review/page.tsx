import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StatusBanner } from "@/components/assignment";
import { ReportsTable } from "@/components/reports-table";
import { PageHead } from "@/components/ui";
import { getAssignments, listReports } from "@/lib/queries";
import { longDate } from "@/lib/time";
import { VISIT_LABEL } from "@/lib/types";
export const metadata: Metadata = { title: "Review reports" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [[a], rows] = await Promise.all([getAssignments({ id }), listReports({ assignment: id })]);
  if (!a) notFound();
  return (
    <>
      <PageHead title="Review, approve and send" sub={`${VISIT_LABEL[a.visit_type]}, ${longDate(a.assignment_date)}. Open each report, check it and approve it. Then select the approved ones and send them.`} back={{ href: `/assignments/${id}`, label: "Assignment" }} />
      {!a.completed_at && <div className="mb-6"><StatusBanner a={a} showTitle={false} /></div>}
      <ReportsTable rows={rows} />
    </>
  );
}
