import postgres from "postgres";

// Server-side connection. It bypasses row level security, so every caller must
// have checked the admin role (requireAdmin) or verified a provider signature.
const g = globalThis as unknown as { aforsSql?: postgres.Sql };

export const sql: postgres.Sql = (g.aforsSql ??= postgres(process.env.DATABASE_URL ?? "postgres://missing-DATABASE_URL", {
  max: 8,
  onnotice: () => {},
  prepare: false, // works with Supabase's transaction pooler
  types: {
    // Keep dates as plain YYYY-MM-DD text: a visit date has no time zone.
    date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
  },
}));

export type Db = postgres.Sql | postgres.TransactionSql;
export type Tx = postgres.TransactionSql;
export const json = (v: unknown) => sql.json(v as postgres.JSONValue);
