import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AnotherLocation, OwnReportForm } from "@/components/own-report";
import { Empty, PageHead } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { toMap, type Question } from "@/lib/engine";
import { loadContext, questionPrompt, type Context } from "@/lib/questionnaire";
import { longDate } from "@/lib/time";
import { VISIT_LABEL, type AssignmentMember, type VisitType } from "@/lib/types";
export const metadata: Metadata = { title: "My report" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  const [am] = /^[0-9a-f-]{36}$/.test(id) ? await sql<(AssignmentMember & { visit_type: VisitType; assignment_date: string; template_id: string; preset_id: string | null; preset_name: string; preset_location: string })[]>`
    select am.*, a.visit_type, a.assignment_date, t.id as template_id, i.id as preset_id, i.name as preset_name, i.location as preset_location
    from assignment_members am join assignments a on a.id = am.assignment_id join questionnaire_templates t on t.visit_type = a.visit_type and t.is_active left join iros i on i.id = a.preset_iro_id
    where am.id = ${id} and am.member_id = ${admin.member_id} and 'internal' = any(am.channels)` : [];
  if (!am) notFound();
  const head = <PageHead title="My field report" sub={`${VISIT_LABEL[am.visit_type]}, ${longDate(am.assignment_date)}`} back={{ href: `/assignments/${am.assignment_id}`, label: "Assignment" }} />;
  if (am.status === "submitted") return <>{head}<Empty title="Your report is submitted"><Link className="link" href={`/assignments/${am.assignment_id}`}>See the assignment</Link></Empty></>;
  if (am.status === "excused") return <>{head}<Empty title="This report was excused" /></>;
  if (am.step === "another") return <>{head}<AnotherLocation amId={id} /></>;

  let ctx = await loadContext(sql, am);
  if (!ctx) {
    // Not started: show the questions without creating anything until the first answer is typed.
    const questions = await sql<Question[]>`select key, position, kind, prompt, options, required, show_if from questions where template_id = ${am.template_id} order by position`;
    ctx = { am, submissionId: "", seq: 1, submitted: false, questions: [...questions], answers: toMap([]), presetIro: am.preset_id ? { id: am.preset_id, name: am.preset_name, location: am.preset_location } : null } satisfies Context;
  }
  const context = ctx;
  const questions = await Promise.all(context.questions.map(async (q) => ({ ...q, prompt: await questionPrompt(sql, context, q) })));
  return <>{head}{context.seq > 1 && <p className="mb-4 font-semibold">Location {context.seq}</p>}<OwnReportForm key={context.submissionId ? context.seq : 1} amId={id} questions={questions} initial={[...context.answers.values()]} preset={!!context.presetIro} /></>;
}
