import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { Decimal } from "@prisma/client/runtime/library";
import { ApiError } from "../../utils/ApiError";
import type { AgentCandidate, AssignmentResult, OrderForAssignment } from "./assignment.types";

// ─── Select sets ────────────────────────────────────────────────────────────

const assignmentResultSelect = {
  id: true,
  orderId: true,
  agentId: true,
  assignedById: true,
  status: true,
  assignmentScore: true,
  assignmentReason: true,
  assignedAt: true,
  agent: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
    },
  },
  order: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
    },
  },
} as const;

// ─── Repository ─────────────────────────────────────────────────────────────

export const assignmentRepository = {
  /**
   * Fetch an order with its pickup area, zone, and area coordinates for assignment.
   */
  async findOrderForAssignment(orderId: string): Promise<OrderForAssignment | null> {
    return prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        pickupLatitude: true,
        pickupLongitude: true,
        pickupArea: {
          select: {
            id: true,
            zone: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
          },
        },
      },
    });
  },

  /**
   * Fetch ONLINE agents operating within the configured radius of the pickup point.
   * Agents without a current location cannot safely be considered for auto-assignment.
   */
  async findAvailableAgents(params: {
    pickupLatitude: number;
    pickupLongitude: number;
    radiusKm: number;
  }): Promise<AgentCandidate[]> {
    const agents = await prisma.agentStatus.findMany({
      where: {
        availability: "ONLINE",
        latitude: { not: null },
        longitude: { not: null },
        user: {
          role: "AGENT",
          status: "ACTIVE",
        },
      },
      select: {
        userId: true,
        availability: true,
        capacity: true,
        activeOrders: true,
        latitude: true,
        longitude: true,
        lastSeenAt: true,
        rating: true,
        acceptanceRate: true,
        vehicleType: true,
        user: {
          select: {
            name: true,
            email: true,
            phone: true,
          },
        },
      },
    });

    const mapped: AgentCandidate[] = agents.map((a) => ({
      userId: a.userId,
      name: a.user.name,
      email: a.user.email,
      phone: a.user.phone,
      availability: a.availability,
      capacity: a.capacity,
      activeOrders: a.activeOrders,
      latitude: a.latitude,
      longitude: a.longitude,
      lastSeenAt: a.lastSeenAt,
      rating: Number(a.rating),
      acceptanceRate: Number(a.acceptanceRate),
      vehicleType: a.vehicleType,
    }));

    return mapped.filter((agent) =>
      agent.latitude !== null &&
      agent.longitude !== null &&
      haversineKm(
        params.pickupLatitude,
        params.pickupLongitude,
        Number(agent.latitude as Decimal),
        Number(agent.longitude as Decimal),
      ) <= params.radiusKm,
    );
  },

  /**
   * Fetch a specific agent's status for manual assignment validation.
   */
  async findAgentStatus(agentId: string): Promise<AgentCandidate | null> {
    const agent = await prisma.agentStatus.findUnique({
      where: { userId: agentId },
      select: {
        userId: true,
        availability: true,
        capacity: true,
        activeOrders: true,
        latitude: true,
        longitude: true,
        lastSeenAt: true,
        rating: true,
        acceptanceRate: true,
        vehicleType: true,
        user: {
          select: {
            name: true,
            email: true,
            phone: true,
            role: true,
            status: true,
          },
        },
      },
    });

    if (!agent || agent.user.role !== "AGENT" || agent.user.status !== "ACTIVE") {
      return null;
    }

    return {
      userId: agent.userId,
      name: agent.user.name,
      email: agent.user.email,
      phone: agent.user.phone,
      availability: agent.availability,
      capacity: agent.capacity,
      activeOrders: agent.activeOrders,
      latitude: agent.latitude,
      longitude: agent.longitude,
      lastSeenAt: agent.lastSeenAt,
      rating: Number(agent.rating),
      acceptanceRate: Number(agent.acceptanceRate),
      vehicleType: agent.vehicleType,
    };
  },

  /**
   * Create assignment, update order status, create tracking event, and
   * increment agent's active orders — all in a single transaction.
   *
   * CONCURRENCY GUARD: locks both the order and agent-status rows before
   * revalidating their mutable state. This serializes competing assignments and
   * prevents an agent from being assigned beyond capacity.
   */
  async createAssignment(params: {
    orderId: string;
    agentId: string;
    assignedById: string;
    score: number | null;
    reason: string;
  }): Promise<AssignmentResult> {
    return prisma.$transaction(async (tx) => {
      const lockedOrders = await tx.$queryRaw<Array<{ status: string }>>(
        Prisma.sql`SELECT "status" FROM "orders" WHERE "id" = ${params.orderId}::uuid FOR UPDATE`,
      );
      const lockedOrder = lockedOrders[0];

      if (!lockedOrder || !["PENDING", "CONFIRMED"].includes(lockedOrder.status)) {
        throw ApiError.badRequest("Order is no longer available for assignment");
      }

      const lockedAgentStatuses = await tx.$queryRaw<
        Array<{ availability: string; capacity: number; activeOrders: number }>
      >(
        Prisma.sql`SELECT "availability", "capacity", "active_orders" AS "activeOrders" FROM "agent_statuses" WHERE "user_id" = ${params.agentId}::uuid FOR UPDATE`,
      );
      const lockedAgentStatus = lockedAgentStatuses[0];

      if (!lockedAgentStatus) {
        throw ApiError.notFound("Agent status not found");
      }
      if (lockedAgentStatus.availability !== "ONLINE") {
        throw ApiError.badRequest("Agent is no longer ONLINE");
      }
      if (lockedAgentStatus.activeOrders >= lockedAgentStatus.capacity) {
        throw ApiError.badRequest(
          `Agent is at full capacity (${lockedAgentStatus.activeOrders}/${lockedAgentStatus.capacity})`,
        );
      }

      const agentUser = await tx.user.findUnique({
        where: { id: params.agentId },
        select: { name: true }
      });
      const agentName = agentUser?.name || params.agentId;

      // 1. Create the assignment
      const assignment = await tx.assignment.create({
        data: {
          orderId: params.orderId,
          agentId: params.agentId,
          assignedById: params.assignedById,
          status: "ACCEPTED",
          assignmentScore: params.score,
          assignmentReason: params.reason,
        },
        select: assignmentResultSelect,
      });

      // 2. Update order status to ASSIGNED
      await tx.order.update({
        where: { id: params.orderId },
        data: { status: "ASSIGNED" },
      });

      // 3. Create tracking event
      await tx.trackingEvent.create({
        data: {
          orderId: params.orderId,
          status: "ASSIGNED",
          description: `Order assigned to agent ${agentName}`,
        },
      });

      // 4. Increment agent's active orders
      await tx.agentStatus.update({
        where: { userId: params.agentId },
        data: {
          activeOrders: { increment: 1 },
        },
      });

      return assignment;
    });
  },

  /**
   * Reassign an order to a new agent.
   */
  async createReassignment(params: {
    orderId: string;
    newAgentId: string;
    assignedById: string;
    reason: string;
    score: number | null;
  }): Promise<AssignmentResult> {
    return prisma.$transaction(async (tx) => {
      // Lock the order
      const lockedOrders = await tx.$queryRaw<Array<{ status: string }>>(
        Prisma.sql`SELECT "status" FROM "orders" WHERE "id" = ${params.orderId}::uuid FOR UPDATE`,
      );
      if (!lockedOrders[0]) {
        throw ApiError.notFound("Order not found");
      }

      // Find the current active assignment
      const currentAssignments = await tx.assignment.findMany({
        where: { orderId: params.orderId, status: "ACCEPTED" }
      });
      const currentAssignment = currentAssignments[0];

      if (!currentAssignment) {
        throw ApiError.badRequest("Order does not have an active assignment to reassign");
      }

      if (currentAssignment.agentId === params.newAgentId) {
        throw ApiError.badRequest("Cannot reassign to the same agent");
      }

      // Check new agent status
      const lockedAgentStatuses = await tx.$queryRaw<
        Array<{ availability: string; capacity: number; activeOrders: number }>
      >(
        Prisma.sql`SELECT "availability", "capacity", "active_orders" AS "activeOrders" FROM "agent_statuses" WHERE "user_id" = ${params.newAgentId}::uuid FOR UPDATE`,
      );
      const newAgentStatus = lockedAgentStatuses[0];

      if (!newAgentStatus) {
        throw ApiError.notFound("New agent status not found");
      }
      if (newAgentStatus.availability !== "ONLINE") {
        throw ApiError.badRequest("New agent is no longer ONLINE");
      }
      if (newAgentStatus.activeOrders >= newAgentStatus.capacity) {
        throw ApiError.badRequest(
          `New agent is at full capacity (${newAgentStatus.activeOrders}/${newAgentStatus.capacity})`,
        );
      }

      // 1. Mark old assignment REASSIGNED
      await tx.assignment.update({
        where: { id: currentAssignment.id },
        data: { status: "REASSIGNED" }
      });

      // 2. Decrement old agent capacity
      await tx.agentStatus.update({
        where: { userId: currentAssignment.agentId },
        data: { activeOrders: { decrement: 1 } }
      });

      const agentUser = await tx.user.findUnique({
        where: { id: params.newAgentId },
        select: { name: true }
      });
      const agentName = agentUser?.name || params.newAgentId;

      // 3. Create new assignment
      const newAssignment = await tx.assignment.create({
        data: {
          orderId: params.orderId,
          agentId: params.newAgentId,
          assignedById: params.assignedById,
          status: "ACCEPTED",
          assignmentScore: params.score,
          assignmentReason: params.reason,
        },
        select: assignmentResultSelect,
      });

      // 4. Update order status to ASSIGNED (it should already be ASSIGNED, but just in case)
      await tx.order.update({
        where: { id: params.orderId },
        data: { status: "ASSIGNED" },
      });

      // 5. Create tracking event
      await tx.trackingEvent.create({
        data: {
          orderId: params.orderId,
          status: "ASSIGNED",
          description: `Order reassigned to agent ${agentName}. Reason: ${params.reason}`,
        },
      });

      // 6. Increment new agent capacity
      await tx.agentStatus.update({
        where: { userId: params.newAgentId },
        data: { activeOrders: { increment: 1 } }
      });

      return newAssignment;
    });
  },
};

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}
