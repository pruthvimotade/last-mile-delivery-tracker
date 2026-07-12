import { logger } from "../../config/logger.config";
import { env } from "../../config/env.config";
import { ApiError } from "../../utils/ApiError";
import { notificationService } from "../notification";
import { prisma } from "../../lib/prisma";
import { emailService } from "../../email/email.service";
import { assignmentRepository } from "./assignment.repository";
import type {
  AgentCandidate,
  AssignmentResult,
  ScoredAgent,
} from "./assignment.types";

// ─── Scoring Constants ──────────────────────────────────────────────────────

const WEIGHTS = {
  DISTANCE: 0.40,
  ACTIVE_DELIVERIES: 0.25,
  RATING: 0.20,
  ACCEPTANCE_RATE: 0.10,
  VEHICLE_SUITABILITY: 0.05,
} as const;

/** Maximum distance (in km) beyond which distance score is 0 */
const MAX_DISTANCE_KM = 50;

// ─── Geo Helpers ────────────────────────────────────────────────────────────

/**
 * Haversine distance between two lat/lng points (in km).
 * Used as a simple proxy for actual driving distance — no external API needed.
 */
function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

// ─── Scoring Engine ─────────────────────────────────────────────────────────

function scoreAgent(
  agent: AgentCandidate,
  pickupLat: number,
  pickupLng: number,
  orderWeight = 0,
  orderVolume = 0,
): ScoredAgent {
  // ── Distance Score (0–100) ─────────────────────────────────────────────
  // Closer agents score higher. If no lat/lng on the agent, score 0.
  let distanceScore = 0;
  let dist = 0;
  if (agent.latitude !== null && agent.longitude !== null) {
    dist = haversineKm(
      Number(agent.latitude),
      Number(agent.longitude),
      pickupLat,
      pickupLng,
    );
    distanceScore = Math.max(0, 100 * (1 - dist / MAX_DISTANCE_KM));
  }

  // ── Active Deliveries Score (0–100) ────────────────────────────────────
  // Less active is better.
  const activeDeliveriesScore = agent.capacity > 0 
    ? Math.max(0, (1 - agent.activeOrders / agent.capacity) * 100) 
    : 100;

  // ── Agent Rating Score (0–100) ─────────────────────────────────────────
  const ratingScore = ((agent.rating ?? 5.0) / 5.0) * 100;

  // ── Acceptance Rate Score (0–100) ──────────────────────────────────────
  const acceptanceRateScore = agent.acceptanceRate ?? 100.0;

  // ── Vehicle Suitability Score (0–100) ──────────────────────────────────
  const vehicle = (agent.vehicleType || "BIKE").toUpperCase();
  let vehicleSuitabilityScore = 100;
  if (orderWeight > 20 || orderVolume > 50000) {
    // Heavy / Large Package
    if (vehicle === "TRUCK") vehicleSuitabilityScore = 100;
    else if (vehicle === "VAN") vehicleSuitabilityScore = 80;
    else vehicleSuitabilityScore = 10;
  } else if (orderWeight > 5 || orderVolume > 10000) {
    // Medium Package
    if (vehicle === "VAN") vehicleSuitabilityScore = 100;
    else if (vehicle === "TRUCK") vehicleSuitabilityScore = 70;
    else vehicleSuitabilityScore = 40;
  } else {
    // Small / Light Package
    if (vehicle === "BIKE") vehicleSuitabilityScore = 100;
    else if (vehicle === "VAN") vehicleSuitabilityScore = 80;
    else vehicleSuitabilityScore = 50;
  }

  // ── Weighted Total ─────────────────────────────────────────────────────
  const totalScore =
    distanceScore * WEIGHTS.DISTANCE +
    activeDeliveriesScore * WEIGHTS.ACTIVE_DELIVERIES +
    ratingScore * WEIGHTS.RATING +
    acceptanceRateScore * WEIGHTS.ACCEPTANCE_RATE +
    vehicleSuitabilityScore * WEIGHTS.VEHICLE_SUITABILITY;

  // Backward compatibility:
  const availabilityScore = agent.availability === "ONLINE" ? 100 : 0;
  const capacityScore = agent.capacity > 0 ? ((agent.capacity - agent.activeOrders) / agent.capacity) * 100 : 0;
  let idleTimeScore = 100;
  if (agent.lastSeenAt) {
    const idleMinutes = (Date.now() - agent.lastSeenAt.getTime()) / 60_000;
    idleTimeScore = Math.min(100, (idleMinutes / 120) * 100);
  }

  return {
    agent,
    distanceScore: +distanceScore.toFixed(2),
    availabilityScore: +availabilityScore.toFixed(2),
    capacityScore: +capacityScore.toFixed(2),
    idleTimeScore: +idleTimeScore.toFixed(2),
    activeDeliveriesScore: +activeDeliveriesScore.toFixed(2),
    ratingScore: +ratingScore.toFixed(2),
    acceptanceRateScore: +acceptanceRateScore.toFixed(2),
    vehicleSuitabilityScore: +vehicleSuitabilityScore.toFixed(2),
    totalScore: +totalScore.toFixed(2),
    distanceKm: +dist.toFixed(2),
  };
}

// ─── Service ────────────────────────────────────────────────────────────────



export const assignmentService = {
  /**
   * AUTO ASSIGNMENT
   *
   * 1. Fetch order & validate status
   * 2. Fetch all ONLINE agents
   * 3. Filter to agents in the pickup zone (via lat/lng within zone areas)
   * 4. Score each agent
   * 5. Pick the highest-scoring agent
   * 6. Create assignment + update order + tracking event (transactional)
   */
  async autoAssign(orderId: string, assignedById: string): Promise<AssignmentResult> {
    // ── 1. Fetch and validate order ─────────────────────────────────────
    const order = await assignmentRepository.findOrderForAssignment(orderId);
    if (!order) {
      throw ApiError.notFound("Order not found");
    }
    if (order.status !== "PENDING" && order.status !== "CONFIRMED") {
      throw ApiError.badRequest(
        `Order cannot be assigned — current status is ${order.status}`,
      );
    }

    // ── 2. Resolve pickup coordinates (from area centroid) ────────────────
    // Filter candidates by zone if pickupArea exists
    let pickupZone = null;
    if (order.pickupArea) {
      pickupZone = order.pickupArea.zone;
    }

    if (order.pickupLatitude === null || order.pickupLongitude === null) {
      throw ApiError.badRequest("Order is missing pickup coordinates");
    }

    const pickupLat = Number(order.pickupLatitude);
    const pickupLng = Number(order.pickupLongitude);

    // Fetch the full order to get dimensions/weights for vehicle suitability
    const fullOrder = await prisma.order.findUnique({
      where: { id: orderId }
    });
    const orderWeight = fullOrder ? Number(fullOrder.actualWeight) : 0;
    const orderVolume = fullOrder ? Number(fullOrder.lengthCm || 0) * Number(fullOrder.widthCm || 0) * Number(fullOrder.heightCm || 0) : 0;

    // ── 3. Fetch nearby available agents ──────────────────────────────
    const availableAgents = await assignmentRepository.findAvailableAgents({
      pickupLatitude: pickupLat,
      pickupLongitude: pickupLng,
      radiusKm: env.AGENT_ASSIGNMENT_RADIUS_KM,
    });

    if (availableAgents.length === 0) {
      let adminEmail = "admin@logistics.in";
      try {
        if (prisma && prisma.user) {
          const adminUser = await prisma.user.findFirst({ where: { role: "ADMIN" } });
          if (adminUser?.email) adminEmail = adminUser.email;
        }
      } catch (e) {}
      void emailService.sendAdminAlert(adminEmail, "No Agent Available", `No online agents found in the area for order #${order.orderNumber}.`);
      throw ApiError.badRequest("No available agents found");
    }

    // ── 4. Filter agents with remaining capacity & matching zone ────────
    const eligibleAgents = availableAgents.filter((a) => {
      const hasCapacity = a.availability === "ONLINE" && a.capacity > a.activeOrders;
      return hasCapacity;
    });

    if (eligibleAgents.length === 0) {
      let adminEmail = "admin@logistics.in";
      try {
        if (prisma && prisma.user) {
          const adminUser = await prisma.user.findFirst({ where: { role: "ADMIN" } });
          if (adminUser?.email) adminEmail = adminUser.email;
        }
      } catch (e) {}
      void emailService.sendAdminAlert(adminEmail, "No Agent Available", `All online agents in the area are at full capacity for order #${order.orderNumber}.`);
      throw ApiError.badRequest("All agents are at full capacity");
    }

    // ── 5. Score agents using real pickup coordinates ─────────────────
    const scoredAgents = eligibleAgents.map((agent) =>
      scoreAgent(agent, pickupLat, pickupLng, orderWeight, orderVolume),
    );

    // ── 6. Pick highest-scoring agent ────────────────────────────────
    scoredAgents.sort((a, b) => b.totalScore - a.totalScore);
    const best = scoredAgents[0];

    logger.info(
      {
        orderId,
        recommendation: {
          agentId: best.agent.userId,
          score: best.totalScore,
          distance: best.distanceKm,
        },
        candidatesCount: scoredAgents.length,
      },
      "Recommendation Generated",
    );

    logger.info(
      {
        orderId,
        orderNumber: order.orderNumber,
        pickupZone: pickupZone?.code || 'DISTANCE_BASED',
        selectedAgent: best.agent.userId,
        score: best.totalScore,
        candidateCount: scoredAgents.length,
      },
      "Auto-assignment: agent selected",
    );

    // ── 6. Create assignment (transactional) ────────────────────────────
    const reason =
      `Auto-assigned. Score: ${best.totalScore} ` +
      `(dist: ${best.distanceScore}, avail: ${best.availabilityScore}, ` +
      `cap: ${best.capacityScore}, idle: ${best.idleTimeScore}). ` +
      `Zone: ${pickupZone?.code || 'DISTANCE_BASED'}. Candidates: ${scoredAgents.length}.`;

    const assignment = await assignmentRepository.createAssignment({
      orderId,
      agentId: best.agent.userId,
      assignedById,
      score: best.totalScore,
      reason,
    });

    void notificationService.sendAgentAssigned(orderId);

    return assignment;
  },

  /**
   * MANUAL ASSIGNMENT
   *
   * 1. Validate order exists and is assignable
   * 2. Validate agent exists, is active, is ONLINE, has capacity
   * 3. Create assignment + update order + tracking event (transactional)
   */
  async manualAssign(
    orderId: string,
    agentId: string,
    assignedById: string,
  ): Promise<AssignmentResult> {
    // ── 1. Validate order ───────────────────────────────────────────────
    const order = await assignmentRepository.findOrderForAssignment(orderId);
    if (!order) {
      throw ApiError.notFound("Order not found");
    }
    if (order.status !== "PENDING" && order.status !== "CONFIRMED") {
      throw ApiError.badRequest(
        `Order cannot be assigned — current status is ${order.status}`,
      );
    }

    // ── 2. Validate agent ───────────────────────────────────────────────
    const agent = await assignmentRepository.findAgentStatus(agentId);
    if (!agent) {
      throw ApiError.notFound("Agent not found or not active");
    }
    if (agent.availability !== "ONLINE") {
      throw ApiError.badRequest(
        `Agent is currently ${agent.availability} — must be ONLINE`,
      );
    }
    if (agent.activeOrders >= agent.capacity) {
      throw ApiError.badRequest(
        `Agent is at full capacity (${agent.activeOrders}/${agent.capacity})`,
      );
    }

    let assignmentScore: number | null = null;
    try {
      if (order.pickupLatitude && order.pickupLongitude) {
        const fullOrder = await prisma.order.findUnique({ where: { id: orderId } });
        const orderWeight = fullOrder ? Number(fullOrder.actualWeight) : 0;
        const orderVolume = fullOrder ? Number(fullOrder.lengthCm || 0) * Number(fullOrder.widthCm || 0) * Number(fullOrder.heightCm || 0) : 0;
        const scored = scoreAgent(agent, Number(order.pickupLatitude), Number(order.pickupLongitude), orderWeight, orderVolume);
        assignmentScore = scored.totalScore;
      }
    } catch (e) {
      logger.warn({ err: e }, "Failed to compute score for manual assignment");
    }

    logger.info(
      {
        orderId,
        orderNumber: order.orderNumber,
        agentId,
        assignedById,
        score: assignmentScore,
      },
      "Manual assignment: agent assigned",
    );

    // ── 3. Create assignment (transactional) ────────────────────────────
    const assignment = await assignmentRepository.createAssignment({
      orderId,
      agentId,
      assignedById,
      score: assignmentScore,
      reason: `Manually assigned by admin ${assignedById}`,
    });

    logger.info(
      {
        orderId,
        agentId,
        assignedById,
      },
      "Agent Assigned",
    );

    void notificationService.sendAgentAssigned(orderId);

    return assignment;
  },

  /**
   * REASSIGN AGENT
   */
  async reassign(
    orderId: string,
    input: { agentId?: string; reason: string },
    callerId: string,
  ): Promise<AssignmentResult> {
    const order = await assignmentRepository.findOrderForAssignment(orderId);
    if (!order) {
      throw ApiError.notFound("Order not found");
    }

    let targetAgentId = input.agentId;
    let assignmentScore: number | null = null;
    let finalReason = input.reason;

    const fullOrder = await prisma.order.findUnique({ where: { id: orderId } });
    const orderWeight = fullOrder ? Number(fullOrder.actualWeight) : 0;
    const orderVolume = fullOrder ? Number(fullOrder.lengthCm || 0) * Number(fullOrder.widthCm || 0) * Number(fullOrder.heightCm || 0) : 0;

    if (!targetAgentId) {
      if (!order.pickupLatitude || !order.pickupLongitude) {
        throw ApiError.badRequest("Pickup coordinates are missing for auto-reassignment");
      }

      const pickupLat = Number(order.pickupLatitude);
      const pickupLng = Number(order.pickupLongitude);

      const availableAgents = await assignmentRepository.findAvailableAgents({
        pickupLatitude: pickupLat,
        pickupLongitude: pickupLng,
        radiusKm: env.AGENT_ASSIGNMENT_RADIUS_KM,
      });

      // Filter out agents with full capacity
      const eligibleAgents = availableAgents.filter(
        (a) => a.availability === "ONLINE" && a.capacity > a.activeOrders,
      );

      if (eligibleAgents.length === 0) {
        throw ApiError.badRequest("No agents available for auto-reassignment in this area");
      }

      const scoredAgents = eligibleAgents.map((agent) =>
        scoreAgent(agent, pickupLat, pickupLng, orderWeight, orderVolume),
      );

      scoredAgents.sort((a, b) => b.totalScore - a.totalScore);
      const best = scoredAgents[0];

      targetAgentId = best.agent.userId;
      assignmentScore = best.totalScore;
      finalReason = `Auto-reassigned. Reason: ${input.reason}. Score: ${best.totalScore}`;

      logger.info(
        {
          orderId,
          recommendation: {
            agentId: best.agent.userId,
            score: best.totalScore,
            distance: best.distanceKm,
          },
          candidatesCount: scoredAgents.length,
        },
        "Recommendation Generated",
      );
    } else {
      const agent = await assignmentRepository.findAgentStatus(targetAgentId);
      if (agent && order.pickupLatitude && order.pickupLongitude) {
        const scored = scoreAgent(agent, Number(order.pickupLatitude), Number(order.pickupLongitude), orderWeight, orderVolume);
        assignmentScore = scored.totalScore;
      }
    }

    const assignment = await assignmentRepository.createReassignment({
      orderId,
      newAgentId: targetAgentId,
      assignedById: callerId,
      score: assignmentScore,
      reason: finalReason,
    });

    logger.info(
      { orderId, newAgentId: targetAgentId, callerId },
      "Order reassigned",
    );

    logger.info(
      {
        orderId,
        agentId: targetAgentId,
        assignedById: callerId,
      },
      "Agent Assigned",
    );

    void notificationService.sendAgentAssigned(orderId);

    return assignment;
  },

  /**
   * GET CANDIDATES
   */
  async getCandidates(orderId: string): Promise<ScoredAgent[]> {
    const order = await assignmentRepository.findOrderForAssignment(orderId);
    if (!order) {
      throw ApiError.notFound("Order not found");
    }

    const pickupLat = order.pickupLatitude ? Number(order.pickupLatitude) : 19.0760;
    const pickupLng = order.pickupLongitude ? Number(order.pickupLongitude) : 72.8777;

    const fullOrder = await prisma.order.findUnique({ where: { id: orderId } });
    const orderWeight = fullOrder ? Number(fullOrder.actualWeight) : 0;
    const orderVolume = fullOrder ? Number(fullOrder.lengthCm || 0) * Number(fullOrder.widthCm || 0) * Number(fullOrder.heightCm || 0) : 0;

    const availableAgents = await assignmentRepository.findAvailableAgents({
      pickupLatitude: pickupLat,
      pickupLongitude: pickupLng,
      radiusKm: 999999, // get all online agents
    });

    const eligibleAgents = availableAgents.filter(
      (a) => a.availability === "ONLINE" && a.capacity > a.activeOrders,
    );

    const scoredAgents = eligibleAgents.map((agent) =>
      scoreAgent(agent, pickupLat, pickupLng, orderWeight, orderVolume),
    );

    scoredAgents.sort((a, b) => b.totalScore - a.totalScore);

    logger.info(
      {
        orderId,
        candidatesCount: scoredAgents.length,
      },
      "Recommendation Generated",
    );

    return scoredAgents;
  },
};
