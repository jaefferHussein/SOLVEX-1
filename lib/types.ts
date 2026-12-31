export type Channel = "whatsapp" | "telegram" | "internal" | "email";
export type ChatChannel = "whatsapp" | "telegram";
export type VisitType = "new_iro" | "follow_up";
export type MemberStatus = "not_sent" | "sent" | "in_progress" | "submitted" | "failed" | "excused";
export type MatchStatus = "pending" | "matched" | "needs_confirmation" | "unconfirmed" | "confirmed";
export type ReportStatus = "generating" | "ready" | "approved" | "sent" | "generation_failed" | "sending_failed";

export const VISIT_LABEL: Record<VisitType, string> = { new_iro: "New IRO", follow_up: "Follow-up" };
export const CHANNEL_LABEL: Record<Channel, string> = {
  whatsapp: "WhatsApp", telegram: "Telegram", internal: "Internal report", email: "Email",
};
export const STATUS_LABEL: Record<MemberStatus, string> = {
  not_sent: "Not sent", sent: "Sent", in_progress: "In progress", submitted: "Submitted", failed: "Failed", excused: "Excused",
};
export const REPORT_LABEL: Record<ReportStatus, string> = {
  generating: "Generating", ready: "Ready for review", approved: "Approved", sent: "Sent",
  generation_failed: "Generation failed", sending_failed: "Sending failed",
};
export const BRANCH_LABEL: Record<string, string> = { iro: "IRO", branch: "DHL branch", headquarters: "DHL Headquarters" };

export type Button = { id: string; label: string };
/** A WhatsApp template to use when free-form messages are not allowed. */
export type Template = { name: "afors_start" | "afors_continue" | "afors_clarify" | "afors_notice"; params: string[]; button?: Button };
export type OutMessage = { text: string; buttons?: Button[]; template?: Template };

export type AssignmentMember = {
  id: string; assignment_id: string; member_id: string; channels: Channel[]; status: MemberStatus;
  step: "start" | "question" | "summary" | "another" | "done"; current_submission_id: string | null; current_key: string | null;
};
export class UserError extends Error {}
