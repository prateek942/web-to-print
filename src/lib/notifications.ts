import type { OrderStatus, ProductDivision, ProofStatus } from "@/types";

export type NotificationEventType =
  | "ORDER_CREATED"
  | "ORDER_REORDERED"
  | "PROOF_STAGED"
  | "PROOF_CHANGES_REQUESTED"
  | "PROOF_APPROVED"
  | "PIPELINE_STAGE_CHANGED";

export type NotificationDeliveryChannel =
  | "resend_email"
  | "webhook"
  | "in_app_fallback";

export interface NotificationRecord {
  id: string;
  eventType: NotificationEventType;
  recipientUserId: string;
  recipientEmail: string;
  orderId: string;
  orderNumber: string;
  subject: string;
  message: string;
  channel: NotificationDeliveryChannel;
  delivered: boolean;
  metadata: {
    status?: OrderStatus;
    previousStatus?: OrderStatus;
    proofVersionNumber?: number;
    proofStatus?: ProofStatus;
    changeNotes?: string | null;
    division?: ProductDivision;
    grandTotal?: number;
    currency?: string;
    sourceOrderId?: string;
  };
  createdAt: string;
}

export interface DispatchNotificationInput {
  eventType: NotificationEventType;
  recipientUserId: string;
  recipientEmail: string;
  orderId: string;
  orderNumber: string;
  subject?: string;
  message?: string;
  metadata?: NotificationRecord["metadata"];
  now?: Date;
  fetchImpl?: typeof fetch;
}

/**
 * In-memory notification log store for deterministic in-app display and unit test verification
 * when external Resend/webhook credentials are not configured.
 */
const IN_APP_NOTIFICATION_LOG: NotificationRecord[] = [];

export function getInAppNotificationsForUser(
  userId: string
): NotificationRecord[] {
  return IN_APP_NOTIFICATION_LOG.filter(
    (n) => n.recipientUserId === userId
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getAllInAppNotifications(): NotificationRecord[] {
  return [...IN_APP_NOTIFICATION_LOG].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export function clearInAppNotifications(): void {
  IN_APP_NOTIFICATION_LOG.length = 0;
}

function buildDefaultSubjectAndMessage(input: DispatchNotificationInput): {
  subject: string;
  message: string;
} {
  const meta = input.metadata ?? {};
  switch (input.eventType) {
    case "ORDER_CREATED":
      return {
        subject: `[${input.orderNumber}] Order Confirmed & Preflight Proof v1 Initialized`,
        message: `Order ${input.orderNumber} has been created (${meta.currency ?? "ZAR"} ${(meta.grandTotal ?? 0).toFixed(2)}). Digital Proof v1 is staged for review.`,
      };
    case "ORDER_REORDERED":
      return {
        subject: `[${input.orderNumber}] One-Click Reorder Created`,
        message: `New order ${input.orderNumber} was cloned from previous order ${meta.sourceOrderId ?? ""} with server-recomputed pricing (${meta.currency ?? "ZAR"} ${(meta.grandTotal ?? 0).toFixed(2)}).`,
      };
    case "PROOF_STAGED":
      return {
        subject: `[${input.orderNumber}] Digital Proof v${meta.proofVersionNumber ?? 1} Ready for Review`,
        message: `A new digital proof version (v${meta.proofVersionNumber ?? 1}) is awaiting your inspection and approval for order ${input.orderNumber}.`,
      };
    case "PROOF_CHANGES_REQUESTED":
      return {
        subject: `[${input.orderNumber}] Proof v${meta.proofVersionNumber ?? 1} Revision Requested`,
        message: `Revision notes recorded on Proof v${meta.proofVersionNumber ?? 1}: "${meta.changeNotes ?? ""}". The next proof version has been staged and production files remain locked.`,
      };
    case "PROOF_APPROVED":
      return {
        subject: `[${input.orderNumber}] Proof v${meta.proofVersionNumber ?? 1} Approved — Production Unlocked`,
        message: `Proof v${meta.proofVersionNumber ?? 1} has been approved. Production output files are unlocked and order ${input.orderNumber} has advanced to PRODUCTION.`,
      };
    case "PIPELINE_STAGE_CHANGED":
      return {
        subject: `[${input.orderNumber}] Production Pipeline Stage Updated to ${meta.status ?? "ORDER"}`,
        message: `Order ${input.orderNumber} moved from ${meta.previousStatus ?? "previous stage"} to ${meta.status ?? "next stage"}.`,
      };
  }
}

/**
 * Dispatches a structured notification for order creation, proof status transitions,
 * or pipeline stage changes.
 * - Uses Resend (`RESEND_API_KEY`) or a configured webhook (`NOTIFICATION_WEBHOOK_URL`) when present.
 * - Always records to the deterministic in-app notification ledger so local/test environments
 *   and the Customer Dashboard notification feed work reliably without external secrets.
 */
export async function dispatchNotification(
  input: DispatchNotificationInput
): Promise<NotificationRecord> {
  const now = input.now ?? new Date();
  const defaults = buildDefaultSubjectAndMessage(input);
  const subject = input.subject ?? defaults.subject;
  const message = input.message ?? defaults.message;

  const resendApiKey = process.env.RESEND_API_KEY;
  const webhookUrl = process.env.NOTIFICATION_WEBHOOK_URL;
  const httpFetch = input.fetchImpl ?? globalThis.fetch;

  let channel: NotificationDeliveryChannel = "in_app_fallback";
  let delivered = true;

  if (resendApiKey && typeof httpFetch === "function") {
    channel = "resend_email";
    try {
      const res = await httpFetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from:
            process.env.NOTIFICATION_FROM_EMAIL ??
            "Web-to-Print Foundry <notifications@webtoprint.local>",
          to: [input.recipientEmail],
          subject,
          text: message,
        }),
      });
      delivered = res.ok;
    } catch {
      delivered = false;
    }
  } else if (webhookUrl && typeof httpFetch === "function") {
    channel = "webhook";
    try {
      const res = await httpFetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: input.eventType,
          recipientUserId: input.recipientUserId,
          recipientEmail: input.recipientEmail,
          orderId: input.orderId,
          orderNumber: input.orderNumber,
          subject,
          message,
          metadata: input.metadata ?? {},
          timestamp: now.toISOString(),
        }),
      });
      delivered = res.ok;
    } catch {
      delivered = false;
    }
  }

  const record: NotificationRecord = {
    id: `notif-${now.getTime()}-${Math.random().toString(36).substring(2, 7)}`,
    eventType: input.eventType,
    recipientUserId: input.recipientUserId,
    recipientEmail: input.recipientEmail,
    orderId: input.orderId,
    orderNumber: input.orderNumber,
    subject,
    message,
    channel,
    delivered,
    metadata: input.metadata ?? {},
    createdAt: now.toISOString(),
  };

  IN_APP_NOTIFICATION_LOG.push(record);
  return record;
}
