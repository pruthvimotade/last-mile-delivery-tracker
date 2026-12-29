import { ApiError } from "../../utils/ApiError";
import { releaseCapacity } from "../assignment/capacity";
import type { OrderStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { OrderStatusInfo, OrderWithOwnership, TrackingEventRow } from "./tracking.types";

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
   * Fetch the minimal order fields needed for ownership checks.
   * Returns customerId and assignments so the service can enforce RBAC.
   */
  async findOrderWithOwnership(orderId: string): Promise<OrderWithOwnership | null> {
    return prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        customerId: true,
        assignments: {
          select: { agentId: true },
        },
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
    expectedStatus: OrderStatus;
    agentId?: string;
    rescheduleId?: string;
    status: OrderStatus;
    description?: string;
    latitude?: number;
    longitude?: number;
    metadata?: Prisma.InputJsonValue;
  }): Promise<TrackingEventRow> {
    return prisma.$transaction(async (tx) => {
      // Claim the exact state validated by the service and lock the order
      // before checking its assignment. Throwing rolls back the claim.
      const claim = await tx.order.updateMany({
        where: { id: params.orderId, status: params.expectedStatus },
        data: { status: params.status },
      });
      if (!claim.count) throw new ApiError(409, "Order changed. Refresh and retry.");
      if (params.agentId) {
        const accepted = await tx.assignment.findFirst({
          where: { orderId: params.orderId, agentId: params.agentId, status: "ACCEPTED" },
        });
        if (!accepted) throw ApiError.forbidden("Accept this order before updating it");
      }
      if (params.rescheduleId) {
        const latest = await tx.reschedule.findFirst({
          where: { orderId: params.orderId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        if (latest?.id !== params.rescheduleId || latest.requestedDate > new Date()) {
          throw new ApiError(409, "Delivery schedule changed");
        }
      }

      // Insert immutable tracking event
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

      const terminalStates = ["DELIVERED", "FAILED", "CANCELLED", "RETURNED"];
      if (terminalStates.includes(params.status)) {
        // Find the active assignment
        const assignment = await tx.assignment.findFirst({
          where: { orderId: params.orderId, status: { in: ["PENDING", "ACCEPTED"] } },
        });

        if (assignment) {
          // Update assignment to COMPLETED or CANCELLED
          const newStatus = params.status === "DELIVERED" ? "COMPLETED" : "CANCELLED";
          await tx.assignment.update({
            where: { id: assignment.id },
            data: { status: newStatus, completedAt: new Date() }
          });

          await releaseCapacity(tx, assignment.agentId);
        }
      }

      return event;
    });
  },
};
