import { sql } from "./db";
import { longDate, today } from "./time";
import type { VisitType } from "./types";

export const PERIODS = { all: "Everything", "7": "Last 7 days", "30": "Last 30 days", "90": "Last 90 days" } as const;
export type Period = keyof typeof PERIODS;
export const asPeriod = (v: string | null | undefined): Period => (v && v in PERIODS ? (v as Period) : "all");

export type VisitRow = { date: string; visit_type: VisitType; iro_id: string; iro: string; location: string; transactions: number | null; amount: number | null; rating: number | null; in_use: boolean | null };
export type IroRow = { id: string; name: string; location: string; visits: number; transactions: number | null; amount: number | null; rating: number | null; last: string };
export type Bucket = { label: string; full: string; iros: number; transactions: number; amount: number };
export type Overview = {
  period: Period; range: string; unit: "day" | "week" | "month"; iros: number; visits: number; transactions: number; amount: number; rating: number | null;
  using: { yes: number; known: number }; buckets: Bucket[]; byIro: IroRow[]; waiting: number;
};

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const short = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(ms(d));

/**
 * Adds everything up. The transaction question asks for the total of an IRO so far, so a second report
 * about the same IRO only adds what is new: two people at one place are never counted twice.
 * `rows` holds the whole history, oldest first, because earlier totals matter for a later period.
 */
export function summarize(rows: VisitRow[], period: Period, now: string): Omit<Overview, "waiting"> {
  const known = new Map<string, { transactions: number; amount: number }>();
  const added = rows.map((r) => {
    const k = known.get(r.iro_id) ?? { transactions: 0, amount: 0 };
    known.set(r.iro_id, k);
    const grow = (key: "transactions" | "amount") => {
      const v = r[key];
      if (v === null) return 0;
      // The first follow-up questionnaire asked for the transactions "since the last visit".
      const more = r.visit_type === "follow_up" ? v : Math.max(0, v - k[key]);
      k[key] += more;
      return more;
    };
    return { ...r, newTransactions: grow("transactions"), newAmount: grow("amount") };
  });
  const start = period === "all" ? (rows[0]?.date ?? now) : iso(ms(now) - (Number(period) - 1) * DAY);
  const last = rows.at(-1)?.date ?? now, end = last > now ? last : now;
  const inside = added.filter((r) => r.date >= start && r.date <= end);
  const avg = (list: VisitRow[]) => { const n = list.flatMap((r) => (r.rating === null ? [] : [r.rating])); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null; };
  const sum = (list: typeof inside, k: "newTransactions" | "newAmount") => list.reduce((t, r) => t + r[k], 0);

  const days = (ms(end) - ms(start)) / DAY + 1;
  const unit = days <= 31 ? "day" : days <= 184 ? "week" : "month";
  const keyOf = (d: string) => (unit === "day" ? d : unit === "week" ? iso(ms(d) - ((new Date(ms(d)).getUTCDay() + 6) % 7) * DAY) : `${d.slice(0, 7)}-01`);
  const buckets: Bucket[] = [];
  for (let k = keyOf(start); k <= end; ) {
    const list = inside.filter((r) => keyOf(r.date) === k);
    buckets.push({
      label: unit === "month" ? short(k, { month: "short", year: "2-digit" }) : short(k, { day: "numeric", month: "short" }),
      full: unit === "day" ? longDate(k) : unit === "week" ? `Week of ${longDate(k)}` : short(k, { month: "long", year: "numeric" }),
      iros: new Set(list.map((r) => r.iro_id)).size, transactions: sum(list, "newTransactions"), amount: sum(list, "newAmount"),
    });
    const next = new Date(ms(k));
    if (unit === "month") next.setUTCMonth(next.getUTCMonth() + 1); else next.setUTCDate(next.getUTCDate() + (unit === "week" ? 7 : 1));
    k = iso(next.getTime());
  }

  const groups = [...Map.groupBy(inside, (r) => r.iro_id).values()];
  const usage = groups.map((g) => g.findLast((r) => r.in_use !== null)?.in_use).filter((v) => v !== undefined);
  return {
    period, unit, buckets, range: start === end ? longDate(start) : `${longDate(start)} to ${longDate(end)}`,
    iros: groups.length, visits: new Set(inside.map((r) => `${r.iro_id} ${r.date}`)).size, transactions: sum(inside, "newTransactions"), amount: sum(inside, "newAmount"), rating: avg(inside),
    using: { yes: usage.filter(Boolean).length, known: usage.length },
    byIro: groups.map((g) => ({
      id: g[0]!.iro_id, name: g[0]!.iro, location: g[0]!.location, visits: new Set(g.map((r) => r.date)).size, last: g.at(-1)!.date, rating: avg(g),
      transactions: g.some((r) => r.transactions !== null) ? sum(g, "newTransactions") : null, amount: g.some((r) => r.amount !== null) ? sum(g, "newAmount") : null,
    })).sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1) || a.name.localeCompare(b.name)),
  };
}

/** Only approved reports count, with your corrections. */
export async function getOverview(period: Period): Promise<Overview> {
  const rows = await sql<(Omit<VisitRow, "in_use"> & { used: string | null; usage: string | null })[]>`
    with v as (
      select s.id, k.key, case when c.id is not null then c.value else a.value end #>> '{}' as value
      from submissions s join reports r on r.submission_id = s.id and r.status in ('approved', 'sent', 'sending_failed')
      cross join (values ('transactions_count'), ('transactions_total'), ('rating'), ('afropay_in_use'), ('afropay_usage')) k(key)
      left join answers a on a.submission_id = s.id and a.question_key = k.key
      left join lateral (select id, value from answer_corrections where submission_id = s.id and question_key = k.key order by created_at desc limit 1) c on true)
    select a.assignment_date as date, a.visit_type, i.id as iro_id, i.name as iro, i.location,
      max(v.value) filter (where v.key = 'transactions_count')::float8 as transactions, max(v.value) filter (where v.key = 'transactions_total')::float8 as amount,
      max(v.value) filter (where v.key = 'rating')::float8 as rating, max(v.value) filter (where v.key = 'afropay_in_use') as used, max(v.value) filter (where v.key = 'afropay_usage') as usage
    from v join submissions s on s.id = v.id join assignment_members am on am.id = s.assignment_member_id join assignments a on a.id = am.assignment_id join iros i on i.id = s.iro_id
    group by s.id, a.id, i.id order by a.assignment_date, s.submitted_at`;
  const now = today();
  const from = period === "all" ? "0001-01-01" : iso(ms(now) - (Number(period) - 1) * DAY);
  const [w] = await sql<{ n: number }[]>`
    select count(*)::int as n from submissions s join assignment_members am on am.id = s.assignment_member_id join assignments a on a.id = am.assignment_id left join reports r on r.submission_id = s.id
    where s.submitted_at is not null and a.assignment_date >= ${from} and coalesce(r.status::text, '') not in ('approved', 'sent', 'sending_failed')`;
  return { ...summarize(rows.map(({ used, usage, ...r }) => ({ ...r, in_use: used !== null ? used === "true" : usage !== null ? usage !== "not_yet" : null })), period, now), waiting: w!.n };
}

/** Round axis steps: 0, half and top. */
export function axisTop(max: number): number {
  if (max <= 2) return 2;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 6, 8, 10].map((m) => m * p).find((t) => t >= max && Number.isInteger(t / 2)) ?? max;
}
export const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const compact = (n: number) => (n < 10_000 ? num(n) : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n));
export const SERIES = [["amount", "Transaction value", "birr"], ["transactions", "Transactions", "transactions"], ["iros", "IROs visited", "IROs"]] as const;
