import { getAdmin } from "@/lib/auth";
import { asPeriod, getOverview } from "@/lib/overview";
import { overviewFileName, renderOverviewPdf } from "@/lib/overview-pdf";
import { pdfResponse } from "@/lib/pdf-response";

export async function GET(req: Request) {
  if (!(await getAdmin())) return new Response("Forbidden", { status: 403 });
  return pdfResponse(await renderOverviewPdf(await getOverview(asPeriod(new URL(req.url).searchParams.get("period")))), overviewFileName(), "inline");
}
