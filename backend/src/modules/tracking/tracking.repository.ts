import type { OrderStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { OrderStatusInfo, TrackingEventRow } from "./tracking.types";

// ─── Select sets ────────────────────────────────────────────────────────────

const trackingEventSelect = {
  id: true,
  orderId: true,
  status: true,
  description: true,
  latitude: true,
  longitude: true,
  metadata: true,
  createdAt: true,
} as const;

// ─── Repository ─────────────────────────────────────────────────────────────

export const trackingRepository = {
  /**
   * Fetch the order's current status (lightweight — no relations).
   */
  async findOrderStatus(orderId: string): Promise<OrderStatusInfo | null> {
    return prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
      },
    });
  },

  /**
   * Fetch the full tracking timeline for an order, ordered chronologically (ASC).
   */
  async findTimeline(orderId: string): Promise<TrackingEventRow[]> {
    return prisma.trackingEvent.findMany({
      where: { orderId },
      select: trackingEventSelect,
      orderBy: { createdAt: "asc" },
    });
  },

  /**
   * Insert a new tracking event and update the order status in a single transaction.
   * TrackingEvent rows are immutable — never updated, only appended.
   */
  async createEventAndUpdateOrder(params: {
    orderId: string;
    status: OrderStatus;
    description?: string;
    latitude?: number;
    longitude?: number;
    metadata?: Prisma.InputJsonValue;
  }): Promise<TrackingEventRow> {
    return prisma.$transaction(async (tx) => {
      // 1. Insert immutable tracking event
      const event = await tx.trackingEvent.create({
        data: {
          orderId: params.orderId,
          status: params.status,
          description: params.description ?? null,
          latitude: params.latitude ?? null,
          longitude: params.longitude ?? null,
          metadata: params.metadata ?? Prisma.JsonNull,
        },
        select: trackingEventSelect,
      });

      // 2. Update order's current status
      await tx.order.update({
        where: { id: params.orderId },
        data: { status: params.status },
      });

      return event;
    });
  },
};
