import { pdfResponse } from "@/lib/pdf-response";
import { fileName } from "@/lib/report";
import { openShare } from "@/lib/share";
import { loadPdf } from "@/lib/supabase-admin";

/** The stored, approved PDF, for whoever holds a working link that includes this report. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  const r = (await openShare(token))?.find((x) => x.id === id && x.current);
  if (!r) return new Response("Not found", { status: 404 });
  return pdfResponse(await loadPdf(r.pdf_path), fileName(r.content), "inline");
}
