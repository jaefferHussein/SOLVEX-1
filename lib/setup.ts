import fs from "node:fs/promises";
import path from "node:path";
import { sql } from "./db";
import { audit } from "./notify";
import { UserError } from "./types";

// One-press setup, so the administrator never has to paste SQL.

/** In order. Each file skips what is already there. */
const UPDATES = ["20261231000003_questions_v2_and_manager_links.sql", "20261231000004_professional_questions.sql", "20261231000005_one_question_for_points_and_clerks.sql", "20261231000006_transactions.sql"];

/** True until the newest questions and the manager links are in the database. */
export async function needsUpdate(): Promise<boolean> {
  const [r] = await sql<{ ok: boolean }[]>`
    select to_regclass('public.report_share_items') is not null
      and (select count(distinct t.visit_type) from questionnaire_templates t join questions q on q.template_id = t.id where t.is_active and q.options::text ~ 'very_cooperative|very_well') = 2
      and exists (select 1 from questionnaire_templates t join questions q on q.template_id = t.id join questions x on x.template_id = t.id and x.key = 'transactions_count' where t.is_active and q.key = 'points_and_clerks') as ok`;
  return !r!.ok;
}

export async function runUpdate(adminId: string) {
  const files = await Promise.all(UPDATES.map((f) => fs.readFile(path.join(process.cwd(), "supabase/migrations", f), "utf8")));
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(4243)`;
    // The files have their own begin and commit for the SQL editor. Here the driver opens the transaction.
    for (const f of files) await tx.unsafe(f.replace(/^(begin|commit);$/gm, ""));
    await audit(tx, adminId, "update", "database", UPDATES.at(-1)!);
  });
  if (await needsUpdate()) throw new UserError("The update did not finish. Nothing was lost. Please try again.");
}

export async function retriesOn(): Promise<boolean> {
  const [t] = await sql<{ ok: boolean }[]>`select to_regclass('cron.job') is not null as ok`;
  if (!t!.ok) return false;
  const [j] = await sql`select 1 from cron.job where command like '%/api/worker%' and active limit 1`;
  return !!j;
}

/** Asks the database to open /api/worker every minute, so failed messages are tried again by themselves. */
export async function turnOnRetries(origin: string, adminId: string) {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new UserError("CRON_SECRET is missing in Vercel. Add it and deploy again.");
  if (!origin.startsWith("https://")) throw new UserError("This works only in the online app.");
  await sql`create extension if not exists pg_cron`;
  await sql`create extension if not exists pg_net`;
  await sql`select cron.schedule('solvex-worker', '* * * * *', format('select net.http_get(url := %L, headers := %L::jsonb, timeout_milliseconds := 55000)',
    ${`${origin}/api/worker`}::text, ${JSON.stringify({ Authorization: `Bearer ${secret}` })}::text))`;
  await audit(sql, adminId, "turn_on", "retries", origin);
}
