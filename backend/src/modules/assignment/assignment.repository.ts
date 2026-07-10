import { prisma } from "../../lib/prisma";
import type { Decimal } from "@prisma/client/runtime/library";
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
        pickupArea: {
          select: {
            id: true,
            latitude: true,
            longitude: true,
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
   * Fetch ONLINE agents filtered to a specific zone.
   * Agents are linked to a zone if they have at least one active assignment in that zone,
   * or if their current lat/lng is within the zone's areas.
   * Simpler approach: fetch all ONLINE agents and let the service score them,
   * but pre-filter by zone by looking at the agent's recent order zone.
   *
   * For correctness without a full geo-index, we filter to agents whose lat/lng
   * is within MAX_DISTANCE_KM of any area centroid in the target zone, or fall back
   * to all ONLINE agents if no agents are in-zone (to avoid leaving orders unassigned).
   *
   * The service layer does distance scoring; agents further away score lower,
   * so near-zone agents naturally win even if some far agents are included.
   */
  async findAvailableAgents(zoneId: string): Promise<AgentCandidate[]> {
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

    // Get all area centroids for the pickup zone, so we can filter nearby agents
    const zoneAreas = await prisma.area.findMany({
      where: { zoneId, isActive: true, latitude: { not: null }, longitude: { not: null } },
      select: { latitude: true, longitude: true },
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
    }));

    // If we have zone areas with centroids, prefer agents within 80 km of any area centroid
    if (zoneAreas.length > 0) {
      const inZone = mapped.filter((agent) => {
        if (agent.latitude === null || agent.longitude === null) return false;
        const agentLat = Number(agent.latitude as Decimal);
        const agentLng = Number(agent.longitude as Decimal);
        return zoneAreas.some((area) => {
          const dLat = toRadSimple(agentLat - Number(area.latitude as Decimal));
          const dLng = toRadSimple(agentLng - Number(area.longitude as Decimal));
          const a =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(toRadSimple(agentLat)) * Math.cos(toRadSimple(Number(area.latitude as Decimal))) *
            Math.sin(dLng / 2) ** 2;
          const dist = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
          return dist <= 80;
        });
      });
      // Fall back to all agents if none are in-zone (avoids leaving orders unassigned)
      if (inZone.length > 0) return inZone;
    }

    return mapped;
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
   *
   * CONCURRENCY GUARD: We re-read the AgentStatus row inside the transaction and
   * verify that capacity has not been filled since the eligibility check in the
   * service layer. This prevents two concurrent auto-assign calls from both
   * writing an assignment to the same agent who only had capacity for one.
   */
  async createAssignment(params: {
    orderId: string;
    agentId: string;
    assignedById: string;
    score: number | null;
    reason: string;
  }): Promise<AssignmentResult> {
    return prisma.$transaction(async (tx) => {
      // ── OPTIMISTIC CAPACITY LOCK ──────────────────────────────────────────
      // Re-read the agent's current state inside the transaction to catch races.
      const agentStatus = await tx.agentStatus.findUniqueOrThrow({
        where: { userId: params.agentId },
      });

      if (agentStatus.activeOrders >= agentStatus.capacity) {
        throw new Error(
          `CAPACITY_EXCEEDED: Agent ${params.agentId} is now at full capacity (${agentStatus.activeOrders}/${agentStatus.capacity}). Concurrent assignment prevented.`,
        );
      }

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

/** Simple degree-to-radian helper (duplicated locally to avoid cross-module import). */
function toRadSimple(deg: number): number {
  return (deg * Math.PI) / 180;
}
