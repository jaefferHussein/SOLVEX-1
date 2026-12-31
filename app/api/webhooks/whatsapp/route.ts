import { after } from "next/server";
import { handleInbound } from "@/lib/conversation";
import { parseWhatsapp, verifyWhatsappSignature } from "@/lib/channels/whatsapp";
import { runJobs } from "@/lib/jobs";
import { applyStatus } from "@/lib/messages";

export const maxDuration = 60;

/** Meta calls this once when you register the webhook address. */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) return new Response(q.get("hub.challenge"));
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyWhatsappSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Forbidden", { status: 403 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }
  const { messages, statuses } = parseWhatsapp(body);
  for (const m of messages) await handleInbound(m);
  for (const s of statuses) await applyStatus("whatsapp", s);
  after(() => runJobs());
  return Response.json({ ok: true });
}
