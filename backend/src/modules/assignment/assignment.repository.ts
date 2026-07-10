import { prisma } from "../../lib/prisma";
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
   * Fetch an order with its pickup area and zone for assignment context.
   */
  async findOrderForAssignment(orderId: string): Promise<OrderForAssignment | null> {
    return prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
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
   * Fetch all ONLINE agents who belong to a specific zone
   * (agents whose AgentStatus has location data and whose user is in a zone's areas).
   *
   * Since agents don't belong to zones directly, we consider agents with
   * ONLINE availability and remaining capacity > activeOrders.
   * Zone filtering is handled in the service layer via lat/lng proximity to zone areas.
   *
   * For simplicity, we fetch all ONLINE agents with available capacity.
   */
  async findAvailableAgents(): Promise<AgentCandidate[]> {
    const agents = await prisma.agentStatus.findMany({
      where: {
        availability: "ONLINE",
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
        user: {
          select: {
            name: true,
            email: true,
            phone: true,
          },
        },
      },
    });

    return agents.map((a) => ({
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
    }));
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
    };
  },

  /**
   * Create assignment, update order status, create tracking event, and
   * increment agent's active orders — all in a single transaction.
   */
  async createAssignment(params: {
    orderId: string;
    agentId: string;
    assignedById: string;
    score: number | null;
    reason: string;
  }): Promise<AssignmentResult> {
    return prisma.$transaction(async (tx) => {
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
          description: `Order assigned to agent ${params.agentId}`,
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
};
