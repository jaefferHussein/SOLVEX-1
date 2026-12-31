import { describe, expect, it } from "vitest";
import { matchIro, normalize, type KnownIro } from "@/lib/matching";

const cherkos: KnownIro = { id: "c", name: "Cherkos IRO", location: "Cherkos, near the church", branch_type: "iro", aliases: [] };
const ayat: KnownIro = { id: "a", name: "Ayat IRO", location: "Ayat, near the square", branch_type: "iro", aliases: [] };
const known = [cherkos, ayat];
const r = (name: string | null, location: string | null, branchType: string | null = "iro") => ({ name, location, branchType });

describe("matchIro", () => {
  it("ignores case, punctuation and DHL/IRO words", () => {
    expect(normalize("DHL  CHERKOS iro.")).toBe("cherkos");
    expect(matchIro(r("DHL CHERKOS iro.", "cherkos"), known)).toEqual({ kind: "match", iroId: "c" });
  });
  it("flags a different spelling instead of guessing", () => {
    const m = matchIro(r("Kirkos", "near church"), known);
    expect(m.kind).toBe("ambiguous");
    expect(m.kind === "ambiguous" && m.candidates[0]?.id).toBe("c");
  });
  it("matches a confirmed alternative name", () =>
    expect(matchIro(r("Kirkos", "near church"), [{ ...cherkos, aliases: ["Kirkos"] }, ayat])).toEqual({ kind: "match", iroId: "c" }));
  it("treats an unrelated place as new", () => expect(matchIro(r("Bole Medhanialem", "Bole"), known)).toEqual({ kind: "new" }));
  it("flags same name in another location", () => expect(matchIro(r("Ayat", "Megenagna"), known).kind).toBe("ambiguous"));
  it("flags same name with another type", () => expect(matchIro(r("Ayat", "Ayat", "branch"), known).kind).toBe("ambiguous"));
  it("flags missing or generic details", () => {
    expect(matchIro(r("DHL IRO", "Sarbet"), known).kind).toBe("ambiguous");
    expect(matchIro(r("Sarbet", null), known).kind).toBe("ambiguous");
  });
  it("understands headquarters spellings", () => {
    const hq: KnownIro = { id: "h", name: "DHL HQ", location: "Gerji", branch_type: "headquarters", aliases: [] };
    expect(matchIro(r("DHL Head Quarters", "gerji", "headquarters"), [hq])).toEqual({ kind: "match", iroId: "h" });
  });
});
