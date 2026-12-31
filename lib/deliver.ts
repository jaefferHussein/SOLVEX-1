import nodemailer from "nodemailer";
import { sql, type Tx } from "./db";
import { isLive } from "./channels/config";
import { sendTelegram, sendTelegramPdf } from "./channels/telegram";
import type { ManagerChat } from "./manager";
import { enqueue } from "./jobs";
import { asPeriod, getOverview, num } from "./overview";
import { overviewFileName, renderOverviewPdf } from "./overview-pdf";
import { audit, notify } from "./notify";
import { renderReportPdf } from "./pdf";
import { assertApprovable, clearReminders, fileName, getReport, notifyAwaiting, type ReportContent } from "./report";
import { storePdf } from "./supabase-admin";
import { longDate } from "./time";
import { UserError } from "./types";

/**
 * Freezes the current version and records who approved it. The PDF is stored as a record of that day;
 * what people open or receive is made from the same frozen text, so it always has the current logo.
 */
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

export type Manager = { name: string; email: string; telegram?: string };
export async function getManager(): Promise<Manager | null> {
  const [m] = await sql<{ value: Manager }[]>`select value from settings where key = 'manager'`;
  return m?.value?.name ? m.value : null;
}

type Receiver = { name: string; address: string; channel: "email" | "telegram" };
async function addDelivery(tx: Tx, reportId: string, adminId: string, to: Receiver, allowRepeat: boolean): Promise<string> {
  const [r] = await tx<{ status: string; approved_version: number | null; pdf_path: string | null; content: ReportContent }[]>`
    select r.status, r.approved_version, r.pdf_path, v.content from reports r left join report_versions v on v.report_id = r.id and v.version = r.approved_version
    where r.id = ${reportId} for no key update of r`;
  if (!r || !["approved", "sent", "sending_failed"].includes(r.status) || !r.approved_version || !r.pdf_path) throw new UserError("Only approved reports can be sent.");
  const [before] = await tx`select 1 from report_deliveries where report_id = ${reportId} and version = ${r.approved_version} and recipient = ${to.address} and status in ('queued', 'sent')`;
  if (before && !allowRepeat) throw new UserError(`${r.content.preparedBy}'s report was already sent to ${to.name}. Tick “Send again” if you want to repeat it.`);
  const [d] = await tx<{ id: string }[]>`
    insert into report_deliveries (report_id, version, channel, recipient_name, recipient, pdf_path, file_name, simulated, created_by)
    values (${reportId}, ${r.approved_version}, ${to.channel}, ${to.name}, ${to.address}, ${r.pdf_path}, ${fileName(r.content)}, ${!isLive(to.channel)}, ${adminId}) returning id`;
  await audit(tx, adminId, "send", "report", reportId, { version: r.approved_version, by: to.channel });
  return d!.id;
}

export async function queueDelivery(tx: Tx, reportId: string, adminId: string, manager: Manager, allowRepeat: boolean) {
  const id = await addDelivery(tx, reportId, adminId, { name: manager.name, address: manager.email, channel: "email" }, allowRepeat);
  await enqueue(tx, "send_report", { deliveryId: id }, { lane: `delivery:${id}` });
}

/** All chosen reports go to the manager's Telegram together, as one PDF from the whole team. */
export async function queueToChat(tx: Tx, reportIds: string[], adminId: string, chat: ManagerChat, allowRepeat: boolean) {
  const ids: string[] = [];
  for (const r of [...new Set(reportIds)].sort()) ids.push(await addDelivery(tx, r, adminId, { name: chat.name, address: chat.chatId, channel: "telegram" }, allowRepeat));
  await enqueue(tx, "send_to_chat", { deliveryIds: ids.join(",") }, { lane: "manager" });
}

const CHANGED = "The report was changed after you pressed send, so it was not sent. Please approve it again.";
export async function deliverToChat({ deliveryIds }: Record<string, string>) {
  const rows = await sql<{ id: string; report_id: string; version: number; recipient: string; pdf_path: string; file_name: string; approved_version: number | null; content: ReportContent }[]>`
    select d.*, r.approved_version, v.content from report_deliveries d join reports r on r.id = d.report_id join report_versions v on v.report_id = d.report_id and v.version = d.version
    where d.id = any(${deliveryIds!.split(",")}::uuid[]) and d.status = 'queued' order by v.content->>'date', v.content->>'iroName'`;
  for (const d of rows) if (d.approved_version !== d.version) await deliveryFailed(d.id, CHANGED);
  const ready = rows.filter((d) => d.approved_version === d.version);
  if (!ready.length) return;
  const live = isLive("telegram"), first = ready[0]!;
  if (live) {
    const line = (c: ReportContent) => `${c.iroName} (${c.visitType}), ${longDate(c.date)}`;
    if (ready.length === 1) await sendTelegramPdf(first.recipient, await renderReportPdf(first.content, { draft: false }), first.file_name, `Rollout report\n${line(first.content)}`);
    else await sendTelegramPdf(first.recipient, await renderReportPdf(ready.map((d) => d.content), { draft: false }), `${first.content.date}_Team-report.pdf`, `Team rollout report, ${ready.length} visits\n${ready.map((d) => line(d.content)).join("\n")}`);
  }
  await sql.begin(async (tx) => { for (const d of ready) await delivered(tx, d, live); });
}
async function delivered(tx: Tx, d: { id: string; report_id: string; version: number }, live: boolean) {
  await tx`update report_deliveries set status = 'sent', simulated = ${!live}, sent_at = now(), error = null where id = ${d.id}`;
  await tx`update reports set status = 'sent', sent_at = now(), error = null where id = ${d.report_id} and approved_version = ${d.version}`;
  await clearReminders(tx, d.report_id);
}
export async function sendOverviewPdf({ chatId, period }: Record<string, string>) {
  const o = await getOverview(asPeriod(period)), pdf = await renderOverviewPdf(o);
  if (isLive("telegram")) await sendTelegramPdf(chatId!, pdf, overviewFileName(), `Overall rollout report\n${o.range}\n${num(o.transactions)} transactions, ${num(o.amount)} birr, ${o.iros} IROs visited`);
}
export const overviewFailed = (error: string) =>
  notify(sql, { kind: "report_failed", title: "The overall report could not be sent", body: error, href: "/overview", key: "overview" });

export async function greetManager({ chatId }: Record<string, string>) {
  if (isLive("telegram")) await sendTelegram(chatId!, { text: "Hello! You are connected to EXM. You will receive the team's rollout reports here as a PDF." });
}

const transport = () => nodemailer.createTransport(process.env.SMTP_URL, { connectionTimeout: 15_000, socketTimeout: 30_000 } as object);

export async function deliverReport({ deliveryId }: Record<string, string>) {
  const [d] = await sql<{ id: string; report_id: string; version: number; recipient: string; recipient_name: string; pdf_path: string; file_name: string; status: string; approved_version: number | null; content: ReportContent }[]>`
    select d.*, r.approved_version, v.content from report_deliveries d join reports r on r.id = d.report_id
    join report_versions v on v.report_id = d.report_id and v.version = d.version where d.id = ${deliveryId!}`;
  if (!d || d.status === "sent") return;
  if (d.approved_version !== d.version) return deliveryFailed(d.id, CHANGED);
  const live = isLive("email");
  const pdf = await renderReportPdf(d.content, { draft: false });
  if (live) {
    const c = d.content;
    await transport().sendMail({
      from: process.env.EMAIL_FROM,
      to: { name: d.recipient_name, address: d.recipient },
      subject: `Afropay ${c.visitType} report: ${c.iroName}, ${longDate(c.date)}`,
      text: `Dear ${d.recipient_name},\n\nPlease find attached the Afropay rollout report for ${c.iroName}, ${longDate(c.date)}.\n\nEXM`,
      attachments: [{ filename: d.file_name, content: pdf, contentType: "application/pdf" }],
      messageId: `<${d.id}@afors>`,
    });
  }
  await sql.begin((tx) => delivered(tx, d, live));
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
  await transport().sendMail({ from: process.env.EMAIL_FROM, to, subject: "EXM test message", text: "This is a test from EXM. Email sending works." });
}
