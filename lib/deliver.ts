import nodemailer from "nodemailer";
import { sql, type Tx } from "./db";
import { isLive } from "./channels/config";
import { enqueue } from "./jobs";
import { audit, notify } from "./notify";
import { renderReportPdf } from "./pdf";
import { assertApprovable, fileName, getReport, notifyAwaiting, type ReportContent } from "./report";
import { loadPdf, storePdf } from "./supabase-admin";
import { longDate } from "./time";
import { UserError } from "./types";

/** Freezes the current version: renders its final PDF, stores it, and records who approved it. */
export async function approveReport(reportId: string, adminId: string, expectedVersion: number) {
  const r = await getReport(sql, reportId);
  assertApprovable(r);
  if (r.current_version !== expectedVersion) throw new UserError("The report changed since you opened it. Please read it again before you approve it.");
  const path = `${reportId}/v${r.current_version}.pdf`;
  await storePdf(path, await renderReportPdf(r.content, { draft: false }));
  await sql.begin(async (tx) => {
    // Check again under a lock: nothing may have changed while the PDF was made.
    const [ok] = await tx`
      update reports r set status = 'approved', approved_version = ${expectedVersion}, approved_by = ${adminId}, approved_at = now(), pdf_path = ${path}, error = null
      from submissions s where r.id = ${reportId} and s.id = r.submission_id and r.status = 'ready' and r.current_version = ${expectedVersion}
        and s.match_status in ('matched', 'confirmed') returning r.id`;
    if (!ok) throw new UserError("The report changed while it was being approved. Please review it again.");
    await tx`update notifications set read_at = now() where dedupe_key = ${`report:${reportId}`} and read_at is null`;
    await notifyAwaiting(tx, r.assignment_id);
    await audit(tx, adminId, "approve", "report", reportId, { version: expectedVersion });
  });
}

export type Manager = { name: string; email: string };
export async function getManager(): Promise<Manager | null> {
  const [m] = await sql<{ value: Manager }[]>`select value from settings where key = 'manager'`;
  return m?.value?.email ? m.value : null;
}

export async function queueDelivery(tx: Tx, reportId: string, adminId: string, manager: Manager, allowRepeat: boolean) {
  const [r] = await tx<{ status: string; approved_version: number | null; pdf_path: string | null; content: ReportContent }[]>`
    select r.status, r.approved_version, r.pdf_path, v.content from reports r left join report_versions v on v.report_id = r.id and v.version = r.approved_version
    where r.id = ${reportId} for no key update of r`;
  if (!r || !["approved", "sent", "sending_failed"].includes(r.status) || !r.approved_version || !r.pdf_path) throw new UserError("Only approved reports can be sent.");
  const [before] = await tx`select 1 from report_deliveries where report_id = ${reportId} and version = ${r.approved_version} and recipient = ${manager.email} and status in ('queued', 'sent')`;
  if (before && !allowRepeat) throw new UserError(`${r.content.preparedBy}'s report was already sent to ${manager.name}. Tick “Send again” if you want to repeat it.`);
  const [d] = await tx<{ id: string }[]>`
    insert into report_deliveries (report_id, version, recipient_name, recipient, pdf_path, file_name, simulated, created_by)
    values (${reportId}, ${r.approved_version}, ${manager.name}, ${manager.email}, ${r.pdf_path}, ${fileName(r.content)}, ${!isLive("email")}, ${adminId}) returning id`;
  await enqueue(tx, "send_report", { deliveryId: d!.id }, { lane: `delivery:${d!.id}` });
  await audit(tx, adminId, "send", "report", reportId, { version: r.approved_version, to: manager.email });
}

const transport = () => nodemailer.createTransport(process.env.SMTP_URL, { connectionTimeout: 15_000, socketTimeout: 30_000 } as object);

export async function deliverReport({ deliveryId }: Record<string, string>) {
  const [d] = await sql<{ id: string; report_id: string; version: number; recipient: string; recipient_name: string; pdf_path: string; file_name: string; status: string; approved_version: number | null; content: ReportContent }[]>`
    select d.*, r.approved_version, v.content from report_deliveries d join reports r on r.id = d.report_id
    join report_versions v on v.report_id = d.report_id and v.version = d.version where d.id = ${deliveryId!}`;
  if (!d || d.status === "sent") return;
  if (d.approved_version !== d.version) return deliveryFailed(d.id, "The report was changed after you pressed send, so it was not sent. Please approve it again.");
  const live = isLive("email");
  const pdf = await loadPdf(d.pdf_path);
  if (live) {
    const c = d.content;
    await transport().sendMail({
      from: process.env.EMAIL_FROM,
      to: { name: d.recipient_name, address: d.recipient },
      subject: `Afropay ${c.visitType} report: ${c.iroName}, ${longDate(c.date)}`,
      text: `Dear ${d.recipient_name},\n\nPlease find attached the Afropay rollout report for ${c.iroName}, ${longDate(c.date)}, prepared by ${c.preparedBy}.\n\nEXM GLOBAL`,
      attachments: [{ filename: d.file_name, content: pdf, contentType: "application/pdf" }],
      messageId: `<${d.id}@afors>`,
    });
  }
  await sql.begin(async (tx) => {
    await tx`update report_deliveries set status = 'sent', simulated = ${!live}, sent_at = now(), error = null where id = ${d.id}`;
    await tx`update reports set status = 'sent', sent_at = now(), error = null where id = ${d.report_id} and approved_version = ${d.version}`;
  });
}

export async function deliveryFailed(deliveryId: string, error: string) {
  await sql.begin(async (tx) => {
    const [d] = await tx<{ report_id: string; file_name: string }[]>`update report_deliveries set status = 'failed', error = ${error} where id = ${deliveryId} and status = 'queued' returning report_id, file_name`;
    if (!d) return;
    await tx`update reports set status = 'sending_failed', error = ${error} where id = ${d.report_id} and status in ('approved', 'sending_failed')`;
    await notify(tx, { kind: "report_failed", title: "A report could not be sent", body: `${d.file_name}: ${error}`, href: `/reports/${d.report_id}`, key: `delivery:${d.report_id}` });
  });
}

export async function testEmail(to: string) {
  await transport().sendMail({ from: process.env.EMAIL_FROM, to, subject: "AFORS test message", text: "This is a test from AFORS. Email sending works." });
}
