import type { OrderStatus } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import { logger } from "../../config/logger.config";
import { ApiError } from "../../utils/ApiError";
import { notificationService } from "../notification";
import { trackingRepository } from "./tracking.repository";
import {
  STATUS_TRANSITIONS,
  type TrackingTimeline,
  type TrackingEventRow,
  type UpdateStatusInput,
} from "./tracking.types";

// ─── Service ────────────────────────────────────────────────────────────────

export const trackingService = {
  /**
   * GET timeline — returns the complete immutable tracking history for an order.
   */
  async getTimeline(orderId: string): Promise<TrackingTimeline> {
    const order = await trackingRepository.findOrderStatus(orderId);
    if (!order) {
      throw ApiError.notFound("Order not found");
    }

    const events = await trackingRepository.findTimeline(orderId);

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      currentStatus: order.status,
      events,
    };
  },

  /**
   * PATCH status — validates the transition, then atomically:
   *   1. Inserts a new TrackingEvent row (immutable)
   *   2. Updates the Order's current status
   */
  async updateStatus(
    orderId: string,
    input: UpdateStatusInput,
  ): Promise<TrackingEventRow> {
    // ── 1. Fetch current order status ───────────────────────────────────
    const order = await trackingRepository.findOrderStatus(orderId);
    if (!order) {
      throw ApiError.notFound("Order not found");
    }

    const currentStatus: OrderStatus = order.status;
    const nextStatus: OrderStatus = input.status;

    // ── 2. Validate transition ──────────────────────────────────────────
    const allowedNext = STATUS_TRANSITIONS[currentStatus];

    if (!allowedNext || !allowedNext.has(nextStatus)) {
      throw ApiError.badRequest(
        `Invalid status transition: ${currentStatus} → ${nextStatus}. ` +
          `Allowed transitions from ${currentStatus}: ${
            allowedNext && allowedNext.size > 0
              ? [...allowedNext].join(", ")
              : "none (terminal state)"
          }`,
      );
    }

    // ── 3. Persist (transactional) ──────────────────────────────────────
    const event = await trackingRepository.createEventAndUpdateOrder({
      orderId,
      status: nextStatus,
      description: input.description,
      latitude: input.latitude,
      longitude: input.longitude,
      metadata: input.metadata as Prisma.InputJsonValue | undefined,
    });

    logger.info(
      {
        orderId,
        orderNumber: order.orderNumber,
        from: currentStatus,
        to: nextStatus,
        eventId: event.id,
      },
      "Order status updated",
    );

    const NOTIFY_ON = ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"];
    if (NOTIFY_ON.includes(nextStatus)) {
      void notificationService.sendStatusUpdate(orderId);
    }

    return event;
  },
};
