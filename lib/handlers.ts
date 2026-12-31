import { deliverReport, deliveryFailed } from "./deliver";
import type { Handlers } from "./jobs";
import { messageFailed, sendQueuedMessage } from "./messages";
import { generateReport, reportFailed } from "./report";

export const handlers: Handlers = {
  send_message: { run: sendQueuedMessage, onFailed: (p, e) => messageFailed(p.messageId!, e) },
  generate_report: { run: (p) => generateReport(p.reportId!), onFailed: (p, e) => reportFailed(p.reportId!, e) },
  send_report: { run: deliverReport, onFailed: (p, e) => deliveryFailed(p.deliveryId!, e) },
};
