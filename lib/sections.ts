/** The order here is the order on screen and in the PDF. Safe to use in the browser. */
export const SECTIONS = [
  ["summary", "Summary"], ["outlet", "Outlet details"], ["activities", "Activities completed"], ["training", "Training and understanding"],
  ["transactions", "Afropay use"], ["owner_feedback", "Clerks and owner"], ["problems", "Problems found"], ["follow_up", "Follow-up needed"], ["rating", "Rating"],
] as const;
export type SectionKey = (typeof SECTIONS)[number][0];
export type Sections = Record<SectionKey, string>;

/** An empty section means that nobody was asked about it, so the reader does not see it. */
export const shownSections = (s: Partial<Sections>) => SECTIONS.flatMap(([key, title]) => (s[key] ? [[key, title, s[key]] as const] : []));
