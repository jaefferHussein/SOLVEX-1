import { describe, expect, it } from "vitest";
import { missingRequired, nextQuestion, pointsAndClerks, parseAnswer, toMap, visibleQuestions, type Question } from "@/lib/engine";

const q = (key: string, kind: Question["kind"], extra: Partial<Question> = {}): Question => ({
  key, kind, position: 1, prompt: key, options: null, required: false, show_if: null, ...extra,
});
const ans = (question_key: string, value: unknown, is_unknown = false) => ({ question_key, raw: String(value), value, is_unknown });

describe("parseAnswer", () => {
  it.each([["3", 3], ["1,250", 1250], ["about 4 clerks", 4], ["two", 2], ["none", 0]])("number %s", (i, n) =>
    expect(parseAnswer(q("clerks", "number"), i)).toMatchObject({ ok: true, value: n }));
  it.each(["3 or 4", "many", "-2", "2.5", ""])("asks again for %s", (i) =>
    expect(parseAnswer(q("clerks", "number"), i).ok).toBe(false));
  it("accepts decimals and separators for money", () =>
    expect(parseAnswer(q("transactions_total", "number"), "12,500.50 birr")).toMatchObject({ value: 12500.5 }));
  it("understands yes and no in English", () => {
    for (const y of ["Yes", "y"]) expect(parseAnswer(q("x", "yesno"), y)).toMatchObject({ value: true });
    for (const n of ["no", "N"]) expect(parseAnswer(q("x", "yesno"), n)).toMatchObject({ value: false });
    expect(parseAnswer(q("x", "yesno"), "maybe").ok).toBe(false);
  });
  it("recognises I don't know", () => {
    for (const s of ["I don't know", "i dont know", "I don’t know"])
      expect(parseAnswer(q("x", "text"), s)).toMatchObject({ unknown: true, value: null });
    expect(parseAnswer(q("x", "text"), "I don't know the owner but the clerk was Abel")).toMatchObject({ unknown: false });
  });
});

describe("flow", () => {
  const qs = [
    q("made", "yesno", { position: 1 }),
    q("count", "number", { position: 2, show_if: { any: [{ key: "made", equals: true }] } }),
    q("iro", "text", { position: 3, required: true, show_if: { any: [{ preset: false }] } }),
  ];
  it("skips questions that do not apply", () => {
    expect(nextQuestion(qs, toMap([ans("made", false)]), false)?.key).toBe("iro");
    expect(nextQuestion(qs, toMap([ans("made", true)]), false)?.key).toBe("count");
    expect(visibleQuestions(qs, toMap([ans("made", false)]), true).map((x) => x.key)).toEqual(["made"]);
  });
  it("flags unknown required answers", () => {
    expect(missingRequired(qs, toMap([ans("made", false), ans("iro", null, true)]), false).map((x) => x.key)).toEqual(["iro"]);
  });
});

it("asks for English when an answer is in Amharic", () => {
  for (const [k, a] of [["text", "ኢንተርኔት ቀርፋፋ ነው"], ["yesno", "አዎ"], ["number", "ሁለት"], ["text", "Internet ቀርፋፋ"]] as const) expect(parseAnswer(q("x", k), a)).toEqual({ ok: false, error: "Please answer in English." });
});

describe("text with suggested answers", () => {
  const p = q("problems", "text", { options: [{ value: "None", label: "None" }] });
  it("accepts the button and any typed text", () => {
    expect(parseAnswer(p, "none")).toMatchObject({ value: "None" });
    expect(parseAnswer(p, "The internet is slow")).toMatchObject({ value: "The internet is slow" });
  });
  it("can hide a question for one particular answer", () => {
    const qs = [q("did", "text", { position: 1 }), q("training", "text", { position: 2, show_if: { any: [{ key: "did", not: "Setup only" }] } })];
    expect(nextQuestion(qs, toMap([ans("did", "Setup only")]), false)).toBeNull();
    expect(nextQuestion(qs, toMap([ans("did", "Both")]), false)?.key).toBe("training");
  });
});

it.each([["2 service points and 4 clerks", 2, 4], ["4 clerks, 2 service points", 2, 4], ["2 and 4", 2, 4], ["two points and four clerks", 2, 4], ["2, 4", 2, 4]])("reads counts from %s", (t, points, clerks) =>
  expect(pointsAndClerks(t)).toEqual({ points, clerks }));
it.each(["3", "many", "2 counters and 4 people", "1 2 3"])("does not guess counts from %s", (t) => expect(pointsAndClerks(t)).toBeNull());
