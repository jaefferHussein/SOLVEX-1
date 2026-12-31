import type { Metadata } from "next";
import { QuestionsForm } from "@/components/settings-form";
import { PageHead } from "@/components/ui";
import { sql } from "@/lib/db";
export const metadata: Metadata = { title: "Questions" };

export default async function Page() {
  const rows = await sql<{ visit_type: "new_iro" | "follow_up"; version: number; key: string; prompt: string }[]>`select t.visit_type, t.version, q.key, q.prompt from questions q join questionnaire_templates t on t.id = q.template_id where t.is_active order by q.position`;
  return (
    <>
      <PageHead title="Questions" sub="Keep {iro} and {open_problems} where they appear. SOLVEX fills them in." back={{ href: "/settings", label: "Settings" }} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {([["new_iro", "New IRO questions"], ["follow_up", "Follow-up questions"]] as const).map(([type, title]) => { const qs = rows.filter((r) => r.visit_type === type); return <QuestionsForm key={type + qs[0]?.version} visitType={type} title={title} questions={qs} />; })}
      </div>
    </>
  );
}
