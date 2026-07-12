import { logger } from "../../config/logger.config";
import { prisma } from "../../lib/prisma";
import { emailService } from "../../email/email.service";
import { notificationRepository } from "./notification.repository";
import { smsProvider } from "./sms.provider";

async function processNotification(orderId: string, subjectPrefix: string) {
  try {
    // 1. Fetch order and relations
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: true,
        assignments: {
          where: { status: "ACCEPTED" },
          include: { agent: true },
          take: 1
        }
      },
    });

    if (!order) {
      logger.error({ orderId }, "Order not found during notification processing");
      return;
    }

    // 2. Fetch history for previous status
    const trackingEvents = await prisma.trackingEvent.findMany({
      where: { orderId },
      orderBy: { createdAt: "desc" },
      take: 2,
    });
    const currentStatus = order.status;
    const previousStatus = trackingEvents[1]?.status || "PENDING";

    // Resolve active agent and admin emails
    const activeAgent = order.assignments?.[0]?.agent;
    const adminUser = await prisma.user.findFirst({ where: { role: "ADMIN" } });
    const adminEmail = adminUser?.email || "admin@logistics.in";

    // 3. Dispatch transactional emails
    
    // A. Customer Notifications
    if (order.customer.email) {
      if (trackingEvents.length <= 1 && currentStatus === "PENDING") {
        // Order just created
        await emailService.sendOrderCreatedEmail(
          order.customer.email,
          order.customer.name,
          order.orderNumber,
          order.actualWeight ? Number(order.actualWeight) : 0,
          order.calculatedPrice ? Number(order.calculatedPrice) : 0,
          order.id
        );
      } else {
        // Status update transaction
        const estDelivery = order.estimatedDuration 
          ? new Date(Date.now() + Number(order.estimatedDuration) * 1000).toLocaleString()
          : "N/A";
        await emailService.sendOrderStatusUpdateEmail(
          order.customer.email,
          order.customer.name,
          order.orderNumber,
          currentStatus,
          previousStatus,
          estDelivery,
          order.id
        );
      }
    }

    // B. Agent Notifications
    if (currentStatus === "ASSIGNED" && activeAgent?.email) {
      // New delivery assigned to active agent
      await emailService.sendAgentAssignmentEmail(
        activeAgent.email,
        activeAgent.name,
        order.orderNumber,
        order.pickupAddress,
        order.dropAddress,
        order.pickupContact || order.customer.phone || "N/A"
      );

      // Check if this was a reassignment to notify the previous agent
      const previousAssignments = await prisma.assignment.findMany({
        where: { orderId, status: "REASSIGNED" },
        orderBy: { assignedAt: "desc" },
        include: { agent: true },
        take: 1
      });
      const prevAgent = previousAssignments[0]?.agent;
      if (prevAgent?.email) {
        await emailService.sendAgentAssignmentEmail(
          prevAgent.email,
          prevAgent.name,
          `${order.orderNumber} (REASSIGNED AWAY)`,
          `DE-ASSIGNED: Order #${order.orderNumber} has been reassigned to another driver.`,
          "N/A",
          "N/A"
        );
      }
    }

    if (currentStatus === "CANCELLED" && activeAgent?.email) {
      // Notify active agent that delivery is cancelled
      await emailService.sendAgentAssignmentEmail(
        activeAgent.email,
        activeAgent.name,
        `${order.orderNumber} (CANCELLED)`,
        `CANCELLED: Order #${order.orderNumber} has been cancelled by the customer/admin.`,
        "N/A",
        "N/A"
      );
    }

    // C. Admin Alerts
    if (currentStatus === "FAILED") {
      await emailService.sendAdminAlert(
        adminEmail,
        "Failed Delivery Alert",
        `Order #${order.orderNumber} has failed delivery status update.`
      );
    }
    if (currentStatus === "CANCELLED") {
      await emailService.sendAdminAlert(
        adminEmail,
        "Order Cancelled Alert",
        `Order #${order.orderNumber} has been cancelled.`
      );
    }

    // 4. Send SMS (fallback/additional notify channel)
    if (order.customer.phone) {
      const trackingLink = `http://localhost:5173/tracking/${order.id}`;
      try {
        await smsProvider.sendSMS({
          to: order.customer.phone,
          body: `Update for Order #${order.orderNumber}: ${currentStatus.replace(/_/g, " ")}. Track here: ${trackingLink}`,
        });
      } catch (err) {
        logger.error({ err }, "SMS dispatch failure");
      }
    }

    // 5. Log notification to database
    await notificationRepository.logNotification({
      userId: order.customerId,
      title: `${subjectPrefix} - Order #${order.orderNumber}`,
      body: `Email and updates dispatched to ${order.customer.email} for status ${currentStatus}`,
      status: "SENT",
    });

  } catch (error) {
    logger.error({ error, orderId }, "Unhandled error during notification processing");
  }
}

export const notificationService = {
  async sendOrderCreated(orderId: string): Promise<void> {
    await processNotification(orderId, "Order Created successfully");
  },

  async sendAgentAssigned(orderId: string): Promise<void> {
    await processNotification(orderId, "Agent Assigned to your Order");
  },

  async sendStatusUpdate(orderId: string): Promise<void> {
    await processNotification(orderId, "Order Status Update");
  },
};
