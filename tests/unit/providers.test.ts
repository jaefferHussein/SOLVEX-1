import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTelegram, sendTelegram, telegramPayload, verifyTelegramSecret } from "@/lib/channels/telegram";
import { parseWhatsapp, sendWhatsapp, verifyWhatsappSignature, whatsappPayloads } from "@/lib/channels/whatsapp";
import { PermanentError } from "@/lib/jobs";
import { writeNarrative, type NarrativeInput } from "@/lib/ai";
import { unsupportedNumbers } from "@/lib/report";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const id = "11111111-1111-4111-8111-111111111111";
beforeEach(() => { vi.stubEnv("WHATSAPP_APP_SECRET", "s3cret"); vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "tg"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("WhatsApp", () => {
  const buttons = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a:${id}:3:${i}`, label: `Option ${i}` }));
  it("uses an approved template when the 24-hour window is closed", () => {
    const [p] = whatsappPayloads("+251911000001", { text: "x", template: { name: "afors_start", params: ["Temesgen", "New\nIRO"], button: { id: `go:${id}`, label: "Start" } } }, false);
    expect(p).toMatchObject({ to: "251911000001", type: "template", template: { name: "afors_start", components: [
      { type: "body", parameters: [{ text: "Temesgen" }, { text: "New IRO" }] }, { type: "button", sub_type: "quick_reply", parameters: [{ type: "payload", payload: `go:${id}` }] }] } });
    expect(() => whatsappPayloads("+1", { text: "x" }, false)).toThrow(PermanentError);
  });
  it("respects Meta's limits: 3 buttons, else a list; long text goes first", () => {
    expect(whatsappPayloads("+1", { text: "q", buttons: buttons(3) }, true)[0]).toMatchObject({ interactive: { type: "button" } });
    expect(whatsappPayloads("+1", { text: "q", buttons: buttons(5) }, true)[0]).toMatchObject({ interactive: { type: "list" } });
    expect(whatsappPayloads("+1", { text: "q".repeat(1500), buttons: buttons(2) }, true).map((p) => p.type)).toEqual(["text", "interactive"]);
  });
  it("accepts only correctly signed webhooks", () => {
    const sig = "sha256=" + crypto.createHmac("sha256", "s3cret").update("{}").digest("hex");
    expect(verifyWhatsappSignature("{}", sig)).toBe(true);
    expect(verifyWhatsappSignature("{ }", sig)).toBe(false);
    expect(verifyWhatsappSignature("{}", null)).toBe(false);
  });
  it("reads texts, button taps, template buttons and delivery updates", () => {
    const wrap = (value: unknown) => ({ entry: [{ changes: [{ value }] }] });
    const m = parseWhatsapp(wrap({ messages: [
      { id: "1", from: "251911", type: "text", text: { body: "hi" } }, { id: "2", from: "251911", type: "interactive", interactive: { button_reply: { id: "s:x", title: "Submit" } } },
      { id: "3", from: "251911", type: "button", button: { payload: "go:x", text: "Start" } }, { id: "4", from: "251911", type: "image" }] })).messages;
    expect(m.map((x) => [x.from, x.text, x.action])).toEqual([["+251911", "hi", undefined], ["+251911", "Submit", "s:x"], ["+251911", "Start", "go:x"], ["+251911", undefined, undefined]]);
    expect(parseWhatsapp(wrap({ statuses: [{ id: "9", status: "failed", errors: [{ title: "Undeliverable" }] }] })).statuses).toEqual([{ providerId: "9", status: "failed", error: "Undeliverable" }]);
  });
  it("retries temporary errors but not permanent ones", async () => {
    vi.stubGlobal("fetch", async () => reply(400, { error: { code: 131026, message: "Undeliverable" } }));
    await expect(sendWhatsapp("+1", { text: "x" }, true)).rejects.toBeInstanceOf(PermanentError);
    vi.stubGlobal("fetch", async () => reply(500, {}));
    await expect(sendWhatsapp("+1", { text: "x" }, true)).rejects.not.toBeInstanceOf(PermanentError);
  });
});

describe("Telegram", () => {
  it("keeps button data inside Telegram's 64-byte limit", () => {
    for (const b of [`a:${id}:18:back`, `n:${id}:yes`, `go:${id}`]) expect(Buffer.byteLength(b)).toBeLessThanOrEqual(64);
    expect(telegramPayload("7", { text: "q", buttons: [{ id: "x", label: "Yes" }] })).toMatchObject({ chat_id: "7", reply_markup: { inline_keyboard: [[{ text: "Yes", callback_data: "x" }]] } });
  });
  it("ignores groups and wrong secrets", () => {
    expect(parseTelegram({ update_id: 1, message: { chat: { id: -5, type: "group" }, text: "hi" } }).messages).toEqual([]);
    expect(verifyTelegramSecret("tg")).toBe(true);
    expect(verifyTelegramSecret("no")).toBe(false);
  });
  it("treats a blocked bot as permanent", async () => {
    vi.stubGlobal("fetch", async () => reply(403, { ok: false, description: "Forbidden: bot was blocked by the user" }));
    await expect(sendTelegram("7", { text: "x" })).rejects.toThrow(/blocked/);
  });
});

describe("AI", () => {
  const input: NarrativeInput = {
    date: "31 December 2026", visitType: "New IRO", iroName: "Cherkos IRO", location: "Cherkos", branchType: "IRO", preparedBy: "Temesgen", transactions: "Not provided", rating: "4 out of 5", answers: {}, clarifications: [],
    source: { activities: [["Activities", "Trained clerks"]], training: [["People trained", null]], owner_feedback: [["Feedback", null]], problems: [["Problems", "Slow internet"]], follow_up: [["Decision", null]] },
  };
  it("sends a structured request and removes invented text from empty sections", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    let sent: Record<string, unknown> = {};
    const written = { summary: "S", activities: "A", training: "T", owner_feedback: "The owner was very satisfied.", problems: "P", follow_up: "F" };
    vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return reply(200, { id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(written) }], usage: { input_tokens: 1, output_tokens: 1 } });
    });
    const { narrative, byAi } = await writeNarrative(input);
    expect(byAi).toBe(true);
    expect(sent).toMatchObject({ output_config: { effort: "medium", format: { type: "json_schema" } } });
    expect(narrative).toEqual({ ...written, training: "Not provided", owner_feedback: "Not provided", follow_up: "Not provided" });
  });
  it("fails clearly when the model stops early", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    vi.stubGlobal("fetch", async () => reply(200, { id: "m", type: "message", role: "assistant", model: "x", stop_reason: "refusal", content: [], usage: { input_tokens: 1, output_tokens: 1 } }));
    await expect(writeNarrative(input)).rejects.toThrow(/did not finish/);
  });
  it("spots numbers that nobody reported", () => expect(unsupportedNumbers("Trained 12 people, 1,500 birr", "trained 4, 1500")).toEqual(["12"]));
});
