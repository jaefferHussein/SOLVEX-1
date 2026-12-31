// The questionnaire engine. Pure functions only: WhatsApp, Telegram and the
// internal form all use exactly this logic, so they can never behave differently.

export type Condition = { key: string; equals: unknown } | { key: string; not: unknown } | { preset: boolean };
export type Question = {
  key: string;
  position: number;
  kind: "text" | "number" | "choice" | "yesno";
  prompt: string;
  options: { value: string; label: string }[] | null;
  required: boolean;
  show_if: { any: Condition[] } | null;
};
export type Answer = { question_key: string; raw: string; value: unknown; is_unknown: boolean };
export type AnswerMap = Map<string, Answer>;
export type Parsed = { ok: true; raw: string; value: unknown; unknown: boolean } | { ok: false; error: string };

export const YES_NO = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

export function toMap(answers: Answer[]): AnswerMap {
  return new Map(answers.map((a) => [a.question_key, a]));
}

export function optionsOf(q: Question) {
  return q.kind === "yesno" ? YES_NO : (q.options ?? []);
}

export function isVisible(q: Question, answers: AnswerMap, preset: boolean): boolean {
  if (!q.show_if) return true;
  return q.show_if.any.some((c) =>
    "preset" in c ? c.preset === preset : "not" in c ? answers.get(c.key)?.value !== c.not : answers.get(c.key)?.value === c.equals,
  );
}

export function visibleQuestions(questions: Question[], answers: AnswerMap, preset: boolean) {
  return [...questions].sort((a, b) => a.position - b.position).filter((q) => isVisible(q, answers, preset));
}

/** The first question still needing an answer, or null when the summary can be shown. */
export function nextQuestion(questions: Question[], answers: AnswerMap, preset: boolean): Question | null {
  return visibleQuestions(questions, answers, preset).find((q) => !answers.has(q.key)) ?? null;
}

export function previousQuestion(questions: Question[], answers: AnswerMap, preset: boolean, key: string): Question | null {
  const list = visibleQuestions(questions, answers, preset);
  const i = list.findIndex((q) => q.key === key);
  return i > 0 ? list[i - 1]! : null;
}

const UNKNOWN = /^(i\s*)?(do\s*n[o'’]?t|dont)\s*know\.?$|^(unknown|not sure|idk)$/i;
const YES = /^(yes|y|yeah|yep|ok)[.!]*$/i;
const NO = /^(no|n|nope)[.!]*$/i;
const WORDS: Record<string, number> = {
  zero: 0, none: 0, no: 0, nobody: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12,
};
const MAX_TEXT = 3000;
/** The manager reads English, so answers in Ethiopic letters are asked for again. */
export const ENGLISH_ONLY = "Please answer in English.";
export const notEnglish = (s: string) => /\p{Script=Ethiopic}/u.test(s);

export function unknownAnswer(): Parsed {
  return { ok: true, raw: "I don't know", value: null, unknown: true };
}

export function parseAnswer(q: Question, input: string): Parsed {
  const raw = input.trim();
  if (!raw) return { ok: false, error: "Please send an answer, or choose “I don't know”." };
  if (raw.length > MAX_TEXT) return { ok: false, error: `That is too long. Please keep it under ${MAX_TEXT} characters.` };
  if (notEnglish(raw)) return { ok: false, error: ENGLISH_ONLY };
  if (UNKNOWN.test(raw)) return unknownAnswer();
  switch (q.kind) {
    case "text": {
      // The options of a text question are only suggestions: anything else is kept as typed.
      const value = q.options?.find((o) => o.label.toLowerCase() === raw.toLowerCase())?.value ?? raw;
      return { ok: true, raw: value, value, unknown: false };
    }
    case "yesno":
      if (YES.test(raw)) return { ok: true, raw, value: true, unknown: false };
      if (NO.test(raw)) return { ok: true, raw, value: false, unknown: false };
      return { ok: false, error: "Please answer Yes or No." };
    case "choice": {
      const options = optionsOf(q);
      const lower = raw.toLowerCase();
      const hit =
        options.find((o) => o.value === lower || o.label.toLowerCase() === lower) ??
        (/^\d$/.test(raw) ? options[Number(raw) - 1] : undefined);
      if (hit) return { ok: true, raw: hit.label, value: hit.value, unknown: false };
      return { ok: false, error: `Please choose one: ${options.map((o) => o.label).join(", ")}.` };
    }
    case "number": {
      const money = q.key === "transactions_total";
      const found = raw.replace(/(\d)[, ](?=\d{3}(\D|$))/g, "$1").match(/-?\d+(\.\d+)?/g) ?? [];
      // Exactly one number, or we ask again: "3 or 4" must not become 3.
      let n = found.length === 1 ? Number(found[0]) : undefined;
      if (found.length === 0) n = WORDS[raw.toLowerCase().replace(/[.!]+$/, "")];
      if (n === undefined || !Number.isFinite(n)) return { ok: false, error: "Please send one number, for example 3." };
      if (n < 0 || n > (money ? 1e10 : 1e6)) return { ok: false, error: "That number does not look right. Please check it." };
      if (!money && !Number.isInteger(n)) return { ok: false, error: "Please send a whole number, for example 3." };
      return { ok: true, raw, value: n, unknown: false };
    }
  }
}

export function displayAnswer(q: Question, a: Pick<Answer, "value" | "raw" | "is_unknown"> | undefined): string {
  if (!a) return "Not answered";
  if (a.is_unknown) return "I don't know";
  if (q.kind === "yesno") return a.value ? "Yes" : "No";
  if (q.kind === "choice") return optionsOf(q).find((o) => o.value === a.value)?.label ?? a.raw;
  if (q.kind === "number") return Number(a.value).toLocaleString("en-US");
  return String(a.value ?? a.raw);
}

export function fillPrompt(prompt: string, vars: { iro?: string; openProblems?: string }): string {
  const problems = vars.openProblems ? `\nLast reported: “${clip(vars.openProblems, 300)}”` : "";
  return prompt.replace("{iro}", vars.iro ?? "the planned IRO").replace("{open_problems}", problems);
}

export function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
}

/** Reads "2 service points and 4 clerks". Two bare numbers follow the order of the question. Null when it is not clear. */
export function pointsAndClerks(text: string | null): { points: number; clerks: number } | null {
  if (!text) return null;
  const words = text.toLowerCase().replace(/[a-z]+/g, (w) => (w !== "no" && w !== "none" && WORDS[w] !== undefined ? String(WORDS[w]) : w));
  const numbers = words.match(/\d+/g) ?? [];
  if (numbers.length !== 2) return null;
  const points = words.match(/(\d+)\s*(?:service\s*)?points?/)?.[1], clerks = words.match(/(\d+)\s*clerks?/)?.[1];
  if (points && clerks) return { points: Number(points), clerks: Number(clerks) };
  return /[a-z]/.test(words.replace(/\b(and|or)\b/g, "")) ? null : { points: Number(numbers[0]), clerks: Number(numbers[1]) };
}

/** Required questions the person could not answer. */
export function missingRequired(questions: Question[], answers: AnswerMap, preset: boolean) {
  return visibleQuestions(questions, answers, preset).filter((q) => q.required && (answers.get(q.key)?.is_unknown ?? true));
}
