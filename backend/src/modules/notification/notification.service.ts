import { logger } from "../../config/logger.config";
import { prisma } from "../../lib/prisma";
import { emailService } from "../../email/email.service";
import { notificationRepository } from "./notification.repository";
import { smsProvider } from "./sms.provider";

async function processNotification(orderId: string, subjectPrefix: string) {
  try {
    // 1. Fetch order and relations (including PENDING and ACCEPTED assignments)
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: true,
        assignments: {
          where: { status: { in: ["ACCEPTED", "PENDING"] } },
          include: { agent: true },
          orderBy: { assignedAt: "desc" },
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

    // Check if it's an admin override
    const isOverride = trackingEvents[0]?.description?.includes("Status overridden by Admin") || false;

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

        await notificationRepository.logNotification({
          userId: order.customerId,
          title: `Order Created - Order #${order.orderNumber}`,
          body: `Email dispatched to ${order.customer.email} for order creation`,
          status: "SENT",
          channel: "EMAIL",
        });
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

        await notificationRepository.logNotification({
          userId: order.customerId,
          title: `${subjectPrefix} - Order #${order.orderNumber}`,
          body: `Email and updates dispatched to ${order.customer.email} for status ${currentStatus}`,
          status: "SENT",
          channel: "EMAIL",
        });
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

      await notificationRepository.logNotification({
        userId: activeAgent.id,
        title: `New Assignment - Order #${order.orderNumber}`,
        body: `Email dispatched to ${activeAgent.email} for order assignment`,
        status: "SENT",
        channel: "EMAIL",
      });

      // Check if this was a reassignment to notify the previous agent
      const previousAssignments = await prisma.assignment.findMany({
        where: { orderId, status: { in: ["REASSIGNED", "EXPIRED", "REJECTED"] } },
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

        await notificationRepository.logNotification({
          userId: prevAgent.id,
          title: `Reassigned Away - Order #${order.orderNumber}`,
          body: `Email dispatched to ${prevAgent.email} for de-assignment`,
          status: "SENT",
          channel: "EMAIL",
        });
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

      await notificationRepository.logNotification({
        userId: activeAgent.id,
        title: `Order Cancelled - Order #${order.orderNumber}`,
        body: `Email dispatched to ${activeAgent.email} for cancellation`,
        status: "SENT",
        channel: "EMAIL",
      });
    }

    if (currentStatus === "RESCHEDULED" && activeAgent?.email) {
      // Notify active agent that delivery is rescheduled
      await emailService.sendAgentAssignmentEmail(
        activeAgent.email,
        activeAgent.name,
        `${order.orderNumber} (RESCHEDULED)`,
        `RESCHEDULED: Order #${order.orderNumber} has a new delivery date, please re-confirm pickup window.`,
        "N/A",
        "N/A"
      );

      await notificationRepository.logNotification({
        userId: activeAgent.id,
        title: `Order Rescheduled - Order #${order.orderNumber}`,
        body: `Email dispatched to ${activeAgent.email} for rescheduling`,
        status: "SENT",
        channel: "EMAIL",
      });
    }

    if (isOverride && activeAgent?.email && currentStatus !== "ASSIGNED" && currentStatus !== "CANCELLED" && currentStatus !== "RESCHEDULED") {
      // Notify agent about admin override
      await emailService.sendAgentAssignmentEmail(
        activeAgent.email,
        activeAgent.name,
        `${order.orderNumber} (STATUS OVERRIDE)`,
        `STATUS OVERRIDE: Admin has overridden the status of Order #${order.orderNumber} to ${currentStatus}.`,
        "N/A",
        "N/A"
      );

      await notificationRepository.logNotification({
        userId: activeAgent.id,
        title: `Status Override - Order #${order.orderNumber}`,
        body: `Email dispatched to ${activeAgent.email} for admin override to ${currentStatus}`,
        status: "SENT",
        channel: "EMAIL",
      });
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

        await notificationRepository.logNotification({
          userId: order.customerId,
          title: `SMS Status Update - Order #${order.orderNumber}`,
          body: `SMS update dispatched to ${order.customer.phone} for status ${currentStatus}`,
          status: "SENT",
          channel: "SMS",
        });
      } catch (err) {
        logger.error({ err }, "SMS dispatch failure");
      }
    }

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
