import { renderReportPdf } from "@/lib/pdf";
import { pdfResponse } from "@/lib/pdf-response";
import { fileName } from "@/lib/report";
import { openShare } from "@/lib/share";
import { loadPdf } from "@/lib/supabase-admin";

/** The stored, approved PDF, for whoever holds a working link that includes this report. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  if (id === "all") {
    const all = (await openShare(token))?.filter((x) => x.current) ?? [];
    if (!all.length) return new Response("Not found", { status: 404 });
    return pdfResponse(await renderReportPdf(all.map((x) => x.content), { draft: false }), `${all[0]!.content.date}_Team-report.pdf`, "inline");
  }
  const r = (await openShare(token))?.find((x) => x.id === id && x.current);
  if (!r) return new Response("Not found", { status: 404 });
  return pdfResponse(await loadPdf(r.pdf_path), fileName(r.content), "inline");
}
