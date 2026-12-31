import type { ChatChannel } from "../types";
export type Inbound = { channel: ChatChannel; eventId: string; from: string; text?: string; action?: string; username?: string; callbackId?: string };
export type StatusUpdate = { providerId: string; status: "sent" | "delivered" | "read" | "failed"; error?: string };
export type ParsedWebhook = { messages: Inbound[]; statuses: StatusUpdate[] };
