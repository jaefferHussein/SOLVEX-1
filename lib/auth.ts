import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import { sql } from "./db";

export async function supabaseServer() {
  const jar = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_KEY!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (all) => {
        try {
          for (const { name, value, options } of all) jar.set(name, value, options);
        } catch {
          // Pages cannot set cookies; proxy.ts refreshes the session instead.
        }
      },
    },
  });
}

export type Admin = { id: string; email: string; full_name: string; member_id: string | null };

/** The one gate for every page, action and download. Permission comes only from profiles.role. */
export const getAdmin = cache(async (): Promise<Admin | null> => {
  const { data } = await (await supabaseServer()).auth.getUser();
  if (!data.user) return null;
  const [p] = await sql<Admin[]>`
    select p.id, p.email, p.full_name, t.id as member_id from profiles p left join team_members t on t.profile_id = p.id where p.id = ${data.user.id} and p.role = 'admin'`;
  return p ?? null;
});

export async function requireAdmin(): Promise<Admin> {
  return (await getAdmin()) ?? redirect("/login");
}
