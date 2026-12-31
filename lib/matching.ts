// Decides whether a reported place is an IRO we already know. Pure functions.
// The rule is: when unsure, ask the administrator. A wrong link is worse than a question.

export type Reported = { name: string | null; location: string | null; branchType: string | null };
export type KnownIro = { id: string; name: string; location: string; branch_type: string | null; aliases: string[] };
export type Candidate = { id: string; name: string; location: string; score: number };
export type MatchResult =
  | { kind: "match"; iroId: string }
  | { kind: "ambiguous"; candidates: Candidate[]; reason: string }
  | { kind: "new" };

const NOISE = new Set([
  "dhl", "iro", "iros", "branch", "office", "outlet", "service", "point", "the", "in", "at", "near", "of", "and", "area",
  "addis", "ababa", "abeba", "ethiopia",
]);

export function tokens(s: string): string[] {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/head\s*quarters?|head\s*office/g, "hq")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((t) => t && !NOISE.has(t));
}

export function normalize(s: string): string {
  return tokens(s).join(" ");
}

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length]!;
}

export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return 1 - distance(a, b) / Math.max(a.length, b.length);
}

/** How well the shorter list of words is covered by the longer one. */
function coverage(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.reduce((sum, t) => sum + Math.max(...long.map((u) => similarity(t, u))), 0) / short.length;
}

export function matchIro(reported: Reported, known: KnownIro[]): MatchResult {
  const name = normalize(reported.name ?? "");
  const location = tokens(reported.location ?? "");
  const scored = known.map((iro) => {
    const names = [iro.name, ...iro.aliases].map(normalize).filter(Boolean);
    const nameScore = Math.max(0, ...names.map((n) => similarity(name, n)));
    const locationScore = coverage(location, tokens(iro.location));
    const typeOk = !reported.branchType || !iro.branch_type || reported.branchType === iro.branch_type;
    return { iro, nameScore, locationScore, typeOk };
  });

  const strong = scored.filter((s) => s.nameScore >= 0.9 && s.locationScore >= 0.75 && s.typeOk);
  if (strong.length === 1) return { kind: "match", iroId: strong[0]!.iro.id };

  const possible = scored
    .filter((s) => s.nameScore >= 0.55 || s.locationScore >= 0.8)
    .sort((a, b) => b.nameScore + b.locationScore - (a.nameScore + a.locationScore));
  const candidates = possible.slice(0, 5).map((s) => ({
    id: s.iro.id,
    name: s.iro.name,
    location: s.iro.location,
    score: Math.round(((s.nameScore + s.locationScore) / 2) * 100),
  }));

  if (!name) return { kind: "ambiguous", candidates, reason: "The name given is not specific enough to identify the place." };
  if (!location.length) return { kind: "ambiguous", candidates, reason: "The location was not given clearly." };
  if (strong.length > 1) return { kind: "ambiguous", candidates, reason: "More than one known IRO fits this name and location." };
  const best = possible[0];
  if (!best) return { kind: "new" };
  const reason =
    best.nameScore >= 0.9 && !best.typeOk
      ? "The name fits a known IRO, but the type of place is different."
      : best.nameScore >= 0.9
        ? "The name fits a known IRO, but the location is different."
        : "This is similar to an IRO you already have.";
  return { kind: "ambiguous", candidates, reason };
}
