import { describe, expect, it } from "vitest";
import { axisTop, summarize, type VisitRow } from "@/lib/overview";

const v = (date: string, iro: string, transactions: number | null, amount: number | null, extra: Partial<VisitRow> = {}): VisitRow =>
  ({ date, iro_id: iro, iro, location: "", visit_type: "new_iro", transactions, amount, rating: 4, in_use: transactions !== null, ...extra });

describe("overall report", () => {
  it("adds up different IROs and counts two people at one IRO once", () => {
    const o = summarize([v("2027-01-01", "A", 12, 8500), v("2027-01-01", "A", 10, 8000, { rating: 2 }), v("2027-01-02", "B", 3, 500.5), v("2027-01-03", "C", null, null)], "all", "2027-01-03");
    expect(o).toMatchObject({ iros: 3, visits: 3, transactions: 15, amount: 9000.5, using: { yes: 2, known: 3 }, unit: "day" });
    expect(o.rating).toBe(3.5);
    expect(o.buckets.map((b) => [b.iros, b.transactions, b.amount])).toEqual([[1, 12, 8500], [1, 3, 500.5], [1, 0, 0]]);
    expect(o.byIro.map((i) => [i.name, i.transactions])).toEqual([["A", 12], ["B", 3], ["C", null]]);
  });
  it("adds only what is new when an IRO is reported again, also across the start of a period", () => {
    const rows = [v("2026-12-01", "A", 10, 1000), v("2027-01-05", "A", 25, 4000), v("2027-01-06", "A", 5, 100, { visit_type: "follow_up" })];
    expect(summarize(rows, "all", "2027-01-06")).toMatchObject({ transactions: 30, amount: 4100, unit: "week" });
    expect(summarize(rows, "7", "2027-01-06")).toMatchObject({ transactions: 20, amount: 3100, iros: 1, visits: 2 });
  });
  it("shows every day, week or month, also the empty ones, and totals agree with the graph", () => {
    const rows = [v("2026-03-15", "A", 5, 50), v("2027-01-06", "B", 7, 70)];
    const o = summarize(rows, "all", "2027-01-06");
    expect(o.unit).toBe("month");
    expect(o.buckets).toHaveLength(11);
    expect(o.buckets.reduce((t, b) => t + b.transactions, 0)).toBe(o.transactions);
    expect(summarize([], "all", "2027-01-06")).toMatchObject({ iros: 0, transactions: 0, rating: null });
    expect(summarize([], "7", "2027-01-06").buckets).toHaveLength(7);
  });
  it.each([[0, 2], [1, 2], [3, 4], [12, 20], [8500, 10000], [41000, 50000], [100, 100]])("axis for %d ends at %d", (max, top) => expect(axisTop(max)).toBe(top));
});
