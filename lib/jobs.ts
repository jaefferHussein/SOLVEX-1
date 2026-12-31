import { json, sql, type Db } from "./db";

export type JobKind = "send_message" | "generate_report" | "send_report" | "send_to_chat" | "greet_manager" | "send_overview";
export type Job = { id: number; kind: JobKind; payload: Record<string, string>; attempts: number; max_attempts: number };
/** Throw this when retrying cannot help (for example: the person blocked the bot). */
export class PermanentError extends Error {}

export async function enqueue(db: Db, kind: JobKind, payload: Record<string, string>, opts: { lane: string; dedupe?: string }) {
  await db`insert into jobs (kind, payload, lane, dedupe_key) values (${kind}, ${json(payload)}, ${opts.lane}, ${opts.dedupe ?? null})
    on conflict (dedupe_key) do nothing`;
}

async function claim(): Promise<Job | undefined> {
  // A worker that died leaves its job "running"; give it back after five minutes.
  await sql`update jobs set status = 'pending' where status = 'running' and started_at < now() - interval '5 minutes'`;
  const [job] = await sql<Job[]>`
    update jobs set status = 'running', started_at = now(), attempts = attempts + 1
    where id = (
      select j.id from jobs j
      where j.status = 'pending' and j.run_after <= now()
        and not exists (select 1 from jobs p where p.lane = j.lane and p.id < j.id and p.status in ('pending', 'running'))
      order by j.id limit 1 for update skip locked)
    and status = 'pending'
    returning id, kind, payload, attempts, max_attempts`;
  return job;
}

export type Handlers = Record<JobKind, { run: (p: Record<string, string>) => Promise<void>; onFailed: (p: Record<string, string>, error: string) => Promise<void> }>;

async function work(handlers: Handlers, until: number): Promise<number> {
  let done = 0;
  while (Date.now() < until) {
    const job = await claim();
    if (!job) break;
    const handler = handlers[job.kind];
    try {
      await handler.run(job.payload);
      await sql`update jobs set status = 'done', last_error = null where id = ${job.id}`;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (e instanceof PermanentError || job.attempts >= job.max_attempts) {
        await sql`update jobs set status = 'failed', last_error = ${message} where id = ${job.id}`;
        await handler.onFailed(job.payload, message);
      } else {
        const wait = 10 * 4 ** (job.attempts - 1); // 10 s, 40 s, 160 s
        await sql`update jobs set status = 'pending', last_error = ${message}, run_after = now() + ${wait} * interval '1 second' where id = ${job.id}`;
      }
    }
    done++;
  }
  return done;
}

export async function runJobs(maxMs = 50_000): Promise<number> {
  const { handlers } = await import("./handlers");
  const until = Date.now() + maxMs;
  const counts = await Promise.all([1, 2, 3].map(() => work(handlers, until)));
  return counts.reduce((a, b) => a + b, 0);
}
