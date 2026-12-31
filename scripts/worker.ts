// Retries and scheduled work for a normal server. On Vercel, call /api/worker on a schedule instead.
import { runJobs } from "../lib/jobs";
console.log("SOLVEX worker is running.");
for (;;) {
  try { await runJobs(); } catch (e) { console.error(e instanceof Error ? e.message : e); }
  await new Promise((r) => setTimeout(r, 5000));
}
