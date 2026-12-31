/** The order here is the order on screen and in the PDF. Safe to use in the browser. */
export const SECTIONS = [
  ["summary", "Summary"], ["outlet", "Outlet details"], ["activities", "Activities completed"], ["training", "Training and understanding"],
  ["transactions", "Afropay use"], ["owner_feedback", "Clerks and owner"], ["problems", "Problems found"], ["follow_up", "Follow-up needed"], ["rating", "Rating"],
] as const;
export type SectionKey = (typeof SECTIONS)[number][0];
export type Sections = Record<SectionKey, string>;

/** An empty section means that nobody was asked about it, so the reader does not see it. */
export const shownSections = (s: Partial<Sections>) => SECTIONS.flatMap(([key, title]) => (s[key] ? [[key, title, s[key]] as const] : []));

/** "Label: value" lines, so that facts can be shown as a table. Null when the text is ordinary writing. */
export function factRows(key: SectionKey, text: string): [string, string][] | null {
  if (key !== "outlet" && key !== "transactions") return null;
  const rows = text.split("\n").map((l) => l.match(/^([^:]{2,60}): (.+)$/)?.slice(1, 3) as [string, string] | undefined);
  return rows.every((r) => r) ? (rows as [string, string][]) : null;
}
/** 4 for "4 out of 5". */
export const stars = (text: string) => Number(text.match(/^([1-5]) out of 5$/)?.[1] ?? 0);
