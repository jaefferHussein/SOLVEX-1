import { deliverReport, deliverToChat, deliveryFailed, greetManager, overviewFailed, sendOverviewPdf } from "./deliver";
import type { Handlers } from "./jobs";
import { messageFailed, sendQueuedMessage } from "./messages";
import { generateReport, reportFailed } from "./report";

export const handlers: Handlers = {
  send_message: { run: sendQueuedMessage, onFailed: (p, e) => messageFailed(p.messageId!, e) },
  generate_report: { run: (p) => generateReport(p.reportId!), onFailed: (p, e) => reportFailed(p.reportId!, e) },
  send_to_chat: { run: deliverToChat, onFailed: async (p, e) => { for (const id of p.deliveryIds!.split(",")) await deliveryFailed(id, e); } },
  send_overview: { run: sendOverviewPdf, onFailed: (_, e) => overviewFailed(e) },
  greet_manager: { run: greetManager, onFailed: async () => {} },
  send_report: { run: deliverReport, onFailed: (p, e) => deliveryFailed(p.deliveryId!, e) },
};
