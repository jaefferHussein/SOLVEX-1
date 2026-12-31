import crypto from "node:crypto";
import { PermanentError } from "../jobs";
import type { OutMessage } from "../types";
import type { ParsedWebhook } from "./types";

const VERSION = process.env.WHATSAPP_API_VERSION || "v23.0";

/** Builds the Cloud API request bodies for one message. Pure, so it can be tested without Meta. */
export function whatsappPayloads(to: string, out: OutMessage, windowOpen: boolean): Record<string, unknown>[] {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to: to.replace(/^\+/, "") };
  if (!windowOpen) {
    if (!out.template) throw new PermanentError("The 24-hour WhatsApp window is closed and this message has no approved template.");
    const { name, params, button } = out.template;
    const components: unknown[] = [
      // Template parameters may not contain line breaks.
      { type: "body", parameters: params.map((text) => ({ type: "text", text: text.replace(/\s+/g, " ").slice(0, 600) })) },
    ];
    if (button) components.push({ type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: button.id }] });
    return [{ ...base, type: "template", template: { name, language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en" }, components } }];
  }
  const buttons = out.buttons ?? [];
  if (!buttons.length) return [{ ...base, type: "text", text: { body: out.text } }];
  const bodies: Record<string, unknown>[] = [];
  let text = out.text;
  // Interactive bodies are limited to 1024 characters; longer text goes first as a normal message.
  if (text.length > 1000) {
    bodies.push({ ...base, type: "text", text: { body: text } });
    text = "Please choose:";
  }
  const interactive =
    buttons.length <= 3
      ? { type: "button", body: { text }, action: { buttons: buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.label.slice(0, 20) } })) } }
      : { type: "list", body: { text }, action: { button: "Choose", sections: [{ title: "Options", rows: buttons.slice(0, 10).map((b) => ({ id: b.id, title: b.label.slice(0, 24) })) }] } };
  bodies.push({ ...base, type: "interactive", interactive });
  return bodies;
}

// Meta error codes where trying again is pointless.
const PERMANENT = new Set([100, 131008, 131009, 131026, 131047, 131051, 132000, 132001, 132005, 132007, 132012, 132015, 190]);

export async function sendWhatsapp(to: string, out: OutMessage, windowOpen: boolean): Promise<string> {
  let id = "";
  for (const body of whatsappPayloads(to, out, windowOpen)) {
    const res = await fetch(`https://graph.facebook.com/${VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { code: number; message: string } };
    if (!res.ok || !data.messages?.[0]) {
      const message = `WhatsApp: ${data.error?.message ?? `HTTP ${res.status}`}`;
      if (data.error && PERMANENT.has(data.error.code)) throw new PermanentError(message);
      throw new Error(message);
    }
    id = data.messages[0].id;
  }
  return id;
}

export function verifyWhatsappSignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !header) return false;
  const expected = Buffer.from("sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex"));
  const given = Buffer.from(header);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

type WaMessage = {
  id: string; from: string; type: string;
  text?: { body: string };
  button?: { payload?: string; text: string };
  interactive?: { button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
};
type WaStatus = { id: string; status: string; errors?: { title?: string; message?: string }[] };

export function parseWhatsapp(body: unknown): ParsedWebhook {
  const out: ParsedWebhook = { messages: [], statuses: [] };
  const entries = (body as { entry?: { changes?: { value?: { messages?: WaMessage[]; statuses?: WaStatus[] } }[] }[] })?.entry ?? [];
  for (const { value } of entries.flatMap((e) => e.changes ?? [])) {
    for (const m of value?.messages ?? []) {
      const reply = m.interactive?.button_reply ?? m.interactive?.list_reply;
      out.messages.push({
        channel: "whatsapp", eventId: m.id, from: `+${m.from}`,
        action: reply?.id ?? m.button?.payload,
        text: reply?.title ?? m.button?.text ?? m.text?.body,
      });
    }
    for (const s of value?.statuses ?? []) {
      if (["sent", "delivered", "read", "failed"].includes(s.status)) {
        out.statuses.push({ providerId: s.id, status: s.status as "sent", error: s.errors?.map((e) => e.message ?? e.title).join("; ") });
      }
    }
  }
  return out;
}
