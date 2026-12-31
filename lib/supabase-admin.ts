import { createClient } from "@supabase/supabase-js";

/** Secret-key client for storage and user creation. Server only. */
export const supabaseAdmin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });

/** Checks a password without touching the login of the person using the app. */
export const supabasePublic = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

export async function storePdf(path: string, pdf: Buffer) {
  const { error } = await supabaseAdmin().storage.from("reports").upload(path, pdf, { contentType: "application/pdf", upsert: true });
  if (error) throw new Error(`The PDF could not be saved: ${error.message}`);
}
export async function loadPdf(path: string): Promise<Buffer> {
  const { data, error } = await supabaseAdmin().storage.from("reports").download(path);
  if (error) throw new Error(`The PDF could not be opened: ${error.message}`);
  return Buffer.from(await data.arrayBuffer());
}
export async function removePdfs(paths: string[]) {
  if (!paths.length) return;
  const { error } = await supabaseAdmin().storage.from("reports").remove(paths);
  if (error) throw new Error(error.message);
}
