import { getAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { renderReportPdf } from "@/lib/pdf";
import { pdfResponse } from "@/lib/pdf-response";
import { fileName, getReport } from "@/lib/report";
import { loadPdf } from "@/lib/supabase-admin";

/** Before approval: a fresh DRAFT. After approval: exactly the stored file the manager receives. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getAdmin())) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const r = await getReport(sql, id);
  if (!r?.content) return new Response("Not found", { status: 404 });
  const pdf = r.pdf_path ? await loadPdf(r.pdf_path) : await renderReportPdf(r.content, { draft: true });
  const name = (r.pdf_path ? "" : "DRAFT_") + fileName(r.content);
  const mode = new URL(req.url).searchParams.has("download") ? "attachment" : "inline";
  return pdfResponse(pdf, name, mode);
}
