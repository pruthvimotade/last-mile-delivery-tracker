import { logger } from "../../config/logger.config";
import { prisma } from "../../lib/prisma";
import { notificationProvider } from "./notification.provider";
import { smsProvider } from "./sms.provider";
import { notificationRepository } from "./notification.repository";
import { emailTemplates } from "./email.templates";

/**
 * Common orchestrator to fetch the order, generate the email, send it, and log it.
 */
async function processNotification(orderId: string, subjectPrefix: string) {
  try {
    // 1. Fetch required relations
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { customer: true },
    });

    if (!order) {
      logger.error({ orderId }, "Order not found during notification processing");
      return;
    }

    if (!order.customer.email) {
      logger.warn({ orderId, customerId: order.customerId }, "Customer has no email; skipping notification");
      return;
    }

    // 2. Build template context
    const trackingLink = `https://your-frontend-domain.com/tracking/${order.id}`; // Hardcoded domain for now, could be in env
    
    const subject = `${subjectPrefix} - Order #${order.orderNumber}`;
    const html = emailTemplates.orderEventTemplate({
      orderNumber: order.orderNumber,
      customerName: order.customer.name,
      status: order.status,
      timestamp: new Date(),
      trackingLink,
      price: order.calculatedPrice,
    });

    // 3. Attempt to send
    let sendStatus: "SENT" | "FAILED" = "SENT";
    try {
      await Promise.all([
        notificationProvider.sendEmail({
          to: order.customer.email,
          subject,
          html,
        }),
        smsProvider.sendSMS({
          to: order.customer.phone || "",
          body: `Update for Order #${order.orderNumber}: ${order.status.replace(/_/g, " ")}. Track here: ${trackingLink}`,
        })
      ]);
    } catch (err) {
      sendStatus = "FAILED";
    }

    // 4. Log to database
    await notificationRepository.logNotification({
      userId: order.customerId,
      title: subject,
      body: `Email dispatched to ${order.customer.email} for status ${order.status}`,
      status: sendStatus,
    });

  } catch (error) {
    // Top-level catch ensures that calling this function never crashes the main thread
    logger.error({ error, orderId }, "Unhandled error during notification processing");
  }
}

export const notificationService = {
  /**
   * Dispatched immediately after an order is successfully created in the DB.
   */
  async sendOrderCreated(orderId: string): Promise<void> {
    await processNotification(orderId, "Order Created successfully");
  },

  /**
   * Dispatched immediately after an agent is assigned.
   */
  async sendAgentAssigned(orderId: string): Promise<void> {
    await processNotification(orderId, "Agent Assigned to your Order");
  },

  /**
   * Dispatched immediately after a tracking status update.
   */
  async sendStatusUpdate(orderId: string): Promise<void> {
    await processNotification(orderId, "Order Status Update");
  },
};
