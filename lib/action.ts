import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin, type Admin } from "./auth";
import { runJobs } from "./jobs";
import { UserError } from "./types";

export type ActionResult = { ok: true; message?: string; id?: string; data?: string } | { ok: false; error: string };

/** Wraps every admin action: checks permission, turns expected problems into clear messages, then sends queued work. */
export async function adminAction(fn: (admin: Admin) => Promise<Omit<Extract<ActionResult, { ok: true }>, "ok"> | void>): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const result = await fn(admin);
    after(() => runJobs());
    revalidatePath("/", "layout");
    return { ok: true, ...result };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    console.error("action failed", e instanceof Error ? e.message : e);
    return { ok: false, error: "Something went wrong and nothing was changed. Please try again." };
  }
}
