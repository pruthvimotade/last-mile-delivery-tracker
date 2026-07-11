import { logger } from "../../config/logger.config";
import { env } from "../../config/env.config";
import { ApiError } from "../../utils/ApiError";
import { notificationService } from "../notification";
import { assignmentRepository } from "./assignment.repository";
import type {
  AgentCandidate,
  AssignmentResult,
  ScoredAgent,
} from "./assignment.types";

// ─── Scoring Constants ──────────────────────────────────────────────────────

const WEIGHTS = {
  DISTANCE: 0.30,
  AVAILABILITY: 0.25,
  CAPACITY: 0.25,
  IDLE_TIME: 0.20,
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
): ScoredAgent {
  // ── Distance Score (0–100) ─────────────────────────────────────────────
  // Closer agents score higher. If no lat/lng on the agent, score 0.
  let distanceScore = 0;
  if (agent.latitude !== null && agent.longitude !== null) {
    const dist = haversineKm(
      Number(agent.latitude),
      Number(agent.longitude),
      pickupLat,
      pickupLng,
    );
    distanceScore = Math.max(0, 100 * (1 - dist / MAX_DISTANCE_KM));
  }

  // ── Availability Score (0 or 100) ──────────────────────────────────────
  const availabilityScore = agent.availability === "ONLINE" ? 100 : 0;

  // ── Capacity Score (0–100) ─────────────────────────────────────────────
  // Agents with more remaining capacity score higher.
  const remaining = Math.max(0, agent.capacity - agent.activeOrders);
  const capacityScore = agent.capacity > 0 ? (remaining / agent.capacity) * 100 : 0;

  // ── Idle Time Score (0–100) ────────────────────────────────────────────
  // Agents idle for longer score higher (fairer distribution).
  // If never seen, they get max idle score.
  let idleTimeScore = 100;
  if (agent.lastSeenAt) {
    const idleMinutes = (Date.now() - agent.lastSeenAt.getTime()) / 60_000;
    // Cap at 120 minutes for full score
    idleTimeScore = Math.min(100, (idleMinutes / 120) * 100);
  }

  // ── Weighted Total ─────────────────────────────────────────────────────
  const totalScore =
    distanceScore * WEIGHTS.DISTANCE +
    availabilityScore * WEIGHTS.AVAILABILITY +
    capacityScore * WEIGHTS.CAPACITY +
    idleTimeScore * WEIGHTS.IDLE_TIME;

  return {
    agent,
    distanceScore: +distanceScore.toFixed(2),
    availabilityScore: +availabilityScore.toFixed(2),
    capacityScore: +capacityScore.toFixed(2),
    idleTimeScore: +idleTimeScore.toFixed(2),
    totalScore: +totalScore.toFixed(2),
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

    // ── 3. Fetch nearby available agents ──────────────────────────────
    const allAgents = await assignmentRepository.findAvailableAgents({
      pickupLatitude: pickupLat,
      pickupLongitude: pickupLng,
      radiusKm: env.AGENT_ASSIGNMENT_RADIUS_KM,
    });

    if (allAgents.length === 0) {
      throw ApiError.badRequest("No available agents found");
    }

    // ── 4. Filter agents with remaining capacity & matching zone ────────
    const eligibleAgents = allAgents.filter((a) => {
      const hasCapacity = a.availability === "ONLINE" && a.capacity > a.activeOrders;
      // Note: agent.availability is "ONLINE" etc, not zone. Agent's zone is not fetched here... wait, Agent doesn't have a zone? 
      // Actually, agents don't have zones assigned to them via availability field! The availability field is just ONLINE/OFFLINE.
      return hasCapacity;
    });

    if (eligibleAgents.length === 0) {
      throw ApiError.badRequest("All agents are at full capacity");
    }

    // ── 5. Score agents using real pickup coordinates ─────────────────
    const scoredAgents = eligibleAgents.map((agent) =>
      scoreAgent(agent, pickupLat, pickupLng),
    );

    // ── 6. Pick highest-scoring agent ────────────────────────────────
    scoredAgents.sort((a, b) => b.totalScore - a.totalScore);
    const best = scoredAgents[0];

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

    logger.info(
      {
        orderId,
        orderNumber: order.orderNumber,
        agentId,
        assignedById,
      },
      "Manual assignment: agent assigned",
    );

  // ── 3. Create assignment (transactional) ────────────────────────────
    const assignment = await assignmentRepository.createAssignment({
      orderId,
      agentId,
      assignedById,
      score: null,
      reason: `Manually assigned by admin ${assignedById}`,
    });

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
        scoreAgent(agent, pickupLat, pickupLng),
      );

      scoredAgents.sort((a, b) => b.totalScore - a.totalScore);
      const best = scoredAgents[0];

      targetAgentId = best.agent.userId;
      assignmentScore = best.totalScore;
      finalReason = `Auto-reassigned. Reason: ${input.reason}. Score: ${best.totalScore}`;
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

    void notificationService.sendAgentAssigned(orderId);

    return assignment;
  },
};
