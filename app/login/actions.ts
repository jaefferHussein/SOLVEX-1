"use server";
import { redirect } from "next/navigation";
import { getAdmin, supabaseServer } from "@/lib/auth";

export async function signIn(_: string | null, form: FormData): Promise<string | null> {
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email: String(form.get("email") ?? ""), password: String(form.get("password") ?? "") });
  if (error) return error.status === 400 ? "The email or password is not correct." : "Login is not available right now. Please try again in a moment.";
  if (!(await getAdmin())) {
    await supabase.auth.signOut();
    return "This account does not have administrator access.";
  }
  redirect("/");
}
export async function signOut() {
  await (await supabaseServer()).auth.signOut();
  redirect("/login");
}
