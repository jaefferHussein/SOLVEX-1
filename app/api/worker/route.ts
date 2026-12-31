import crypto from "node:crypto";
import { runJobs } from "@/lib/jobs";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Called on a schedule, so failed sends are retried even when nobody has the app open. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return new Response("Forbidden", { status: 403 });
  return Response.json({ processed: await runJobs() });
}
export const POST = GET;
