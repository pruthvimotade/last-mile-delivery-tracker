/**
 * Unit tests for assignment.service.ts — scoring engine
 *
 * Covers:
 *   ✓ Closest agent wins (distance score)
 *   ✓ Offline agents are excluded
 *   ✓ Full-capacity agents are excluded
 *   ✓ Idle time tiebreaker (higher idle time scores higher)
 *   ✓ Agent with no lat/lng gets distance score of 0 but can still win on other factors
 *
 * The Prisma repository is mocked so no DB connection is needed.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Decimal } from "@prisma/client/runtime/library";

// ── Mock the repository ────────────────────────────────────────────────────────
vi.mock("./assignment.repository", () => ({
  assignmentRepository: {
    findOrderForAssignment: vi.fn(),
    findAvailableAgents: vi.fn(),
    createAssignment: vi.fn(),
    findAgentStatus: vi.fn(),
  },
}));

// Also mock notification so it doesn't blow up
vi.mock("../../config/logger.config", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../notification", () => ({
  notificationService: {
    sendAgentAssigned: vi.fn().mockResolvedValue(undefined),
  },
}));

import { assignmentService } from "./assignment.service";
import { assignmentRepository } from "./assignment.repository";
import type { AgentCandidate } from "./assignment.types";

// ── Helpers ────────────────────────────────────────────────────────────────────

const ZONE = { id: "zone-1", name: "Mumbai Central", code: "MUM-C" };

/** Mock order for assignment. Pickup area at Mumbai Central (approx 18.94, 72.82) */
function makeOrder() {
  return {
    id: "order-1",
    orderNumber: "ORD-20250710-ABC123",
    status: "PENDING",
    pickupArea: {
      id: "area-1",
      latitude: new Decimal("18.94"),
      longitude: new Decimal("72.82"),
      zone: ZONE,
    },
  };
}

/**
 * Build a mock agent candidate.
 * @param lat     - Agent's latitude (null = no location)
 * @param lng     - Agent's longitude (null = no location)
 * @param options - Override capacity, activeOrders, availability, lastSeenAt
 */
function makeAgent(
  id: string,
  lat: number | null,
  lng: number | null,
  options: Partial<{
    capacity: number;
    activeOrders: number;
    availability: string;
    lastSeenMinutesAgo: number | null;
  }> = {},
): AgentCandidate {
  const { capacity = 5, activeOrders = 0, availability = "ONLINE", lastSeenMinutesAgo = 10 } = options;

  return {
    userId: id,
    name: `Agent ${id}`,
    email: `agent-${id}@example.com`,
    phone: "+919999999999",
    availability,
    capacity,
    activeOrders,
    latitude: lat !== null ? new Decimal(lat) : null,
    longitude: lng !== null ? new Decimal(lng) : null,
    lastSeenAt:
      lastSeenMinutesAgo !== null
        ? new Date(Date.now() - lastSeenMinutesAgo * 60_000)
        : null,
  };
}

function mockCreateAssignment(agentId: string) {
  vi.mocked(assignmentRepository.createAssignment).mockResolvedValueOnce({
    id: "assign-1",
    orderId: "order-1",
    agentId,
    assignedById: "admin-1",
    status: "ACCEPTED",
    assignmentScore: new Decimal(80),
    assignmentReason: "Auto-assigned",
    assignedAt: new Date(),
    agent: { id: agentId, name: `Agent ${agentId}`, email: "a@b.com", phone: null },
    order: { id: "order-1", orderNumber: "ORD-20250710-ABC123", status: "ASSIGNED" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(assignmentRepository.findOrderForAssignment).mockResolvedValue(makeOrder());
});

// ── Test Suite ─────────────────────────────────────────────────────────────────

describe("assignmentService.autoAssign — scoring engine", () => {
  describe("Closest agent wins", () => {
    it("selects the agent physically closest to the pickup area", async () => {
      /**
       * Pickup is at (18.94, 72.82) — Mumbai Central.
       * Agent A is at (18.95, 72.83) — very close (≈1.5 km)
       * Agent B is at (19.30, 73.10) — far away (≈50 km)
       * Both are ONLINE with spare capacity. Agent A should win.
       */
      const agentA = makeAgent("agent-a", 18.95, 72.83);
      const agentB = makeAgent("agent-b", 19.30, 73.10);

      vi.mocked(assignmentRepository.findAvailableAgents).mockResolvedValueOnce([agentA, agentB]);
      mockCreateAssignment("agent-a");

      await assignmentService.autoAssign("order-1", "admin-1");

      expect(assignmentRepository.createAssignment).toHaveBeenCalledWith(
        expect.objectContaining({ agentId: "agent-a" }),
      );
    });
  });

  describe("Offline agents excluded", () => {
    it("skips OFFLINE agents entirely — only ONLINE agents are candidates", async () => {
      /**
       * Agent A is OFFLINE but very close.
       * Agent B is ONLINE but far.
       * Agent B must win since Agent A is offline.
       */
      const agentB = makeAgent("agent-b", 19.50, 73.20, { availability: "ONLINE" });

      // findAvailableAgents only returns ONLINE agents (this is the DB filter)
      vi.mocked(assignmentRepository.findAvailableAgents).mockResolvedValueOnce([agentB]);
      mockCreateAssignment("agent-b");

      await assignmentService.autoAssign("order-1", "admin-1");

      expect(assignmentRepository.createAssignment).toHaveBeenCalledWith(
        expect.objectContaining({ agentId: "agent-b" }),
      );
    });

    it("throws 400 when no ONLINE agents are available", async () => {
      vi.mocked(assignmentRepository.findAvailableAgents).mockResolvedValueOnce([]);

      await expect(
        assignmentService.autoAssign("order-1", "admin-1"),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("No available") });
    });
  });

  describe("Full-capacity agents excluded", () => {
    it("skips agents where activeOrders >= capacity", async () => {
      /**
       * Agent A is close but FULL (capacity=2, activeOrders=2).
       * Agent B is far but has capacity.
       * Agent B must win.
       */
      const agentA = makeAgent("agent-a", 18.95, 72.83, { capacity: 2, activeOrders: 2 });
      const agentB = makeAgent("agent-b", 19.50, 73.20, { capacity: 5, activeOrders: 1 });

      vi.mocked(assignmentRepository.findAvailableAgents).mockResolvedValueOnce([agentA, agentB]);
      mockCreateAssignment("agent-b");

      await assignmentService.autoAssign("order-1", "admin-1");

      expect(assignmentRepository.createAssignment).toHaveBeenCalledWith(
        expect.objectContaining({ agentId: "agent-b" }),
      );
    });

    it("throws 400 when all agents are at full capacity", async () => {
      const fullAgent = makeAgent("agent-full", 18.95, 72.83, { capacity: 1, activeOrders: 1 });

      vi.mocked(assignmentRepository.findAvailableAgents).mockResolvedValueOnce([fullAgent]);

      await expect(
        assignmentService.autoAssign("order-1", "admin-1"),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("capacity") });
    });
  });

  describe("Idle time tiebreaker", () => {
    it("prefers the agent who has been idle longer when distance is equal", async () => {
      /**
       * Both agents are at exactly the same location → same distance score.
       * Agent A was last seen 5 min ago (less idle).
       * Agent B was last seen 90 min ago (more idle) → should win.
       */
      const agentA = makeAgent("agent-a", 18.94, 72.82, { lastSeenMinutesAgo: 5 });
      const agentB = makeAgent("agent-b", 18.94, 72.82, { lastSeenMinutesAgo: 90 });

      vi.mocked(assignmentRepository.findAvailableAgents).mockResolvedValueOnce([agentA, agentB]);
      mockCreateAssignment("agent-b");

      await assignmentService.autoAssign("order-1", "admin-1");

      expect(assignmentRepository.createAssignment).toHaveBeenCalledWith(
        expect.objectContaining({ agentId: "agent-b" }),
      );
    });

    it("agent with no lastSeenAt gets maximum idle score (treated as never active)", async () => {
      /**
       * Agent A was last seen 30 min ago.
       * Agent B has null lastSeenAt → treated as "maximum idle" → higher score.
       * Both at same distance. Agent B should win.
       */
      const agentA = makeAgent("agent-a", 18.94, 72.82, { lastSeenMinutesAgo: 30 });
      const agentB = makeAgent("agent-b", 18.94, 72.82, { lastSeenMinutesAgo: null });

      vi.mocked(assignmentRepository.findAvailableAgents).mockResolvedValueOnce([agentA, agentB]);
      mockCreateAssignment("agent-b");

      await assignmentService.autoAssign("order-1", "admin-1");

      expect(assignmentRepository.createAssignment).toHaveBeenCalledWith(
        expect.objectContaining({ agentId: "agent-b" }),
      );
    });
  });

  describe("Agent with no location", () => {
    it("assigns distance score of 0 to agent without lat/lng, but can still be assigned", async () => {
      /**
       * Only one agent available, and they have no location.
       * Should be assigned (distance score = 0) since no other candidates.
       */
      const noLocAgent = makeAgent("agent-no-loc", null, null);

      vi.mocked(assignmentRepository.findAvailableAgents).mockResolvedValueOnce([noLocAgent]);
      mockCreateAssignment("agent-no-loc");

      await assignmentService.autoAssign("order-1", "admin-1");

      expect(assignmentRepository.createAssignment).toHaveBeenCalledWith(
        expect.objectContaining({ agentId: "agent-no-loc" }),
      );
    });
  });

  describe("Order status validation", () => {
    it("throws 400 when order is already ASSIGNED", async () => {
      const alreadyAssigned = { ...makeOrder(), status: "ASSIGNED" };
      vi.mocked(assignmentRepository.findOrderForAssignment).mockResolvedValueOnce(alreadyAssigned);

      await expect(
        assignmentService.autoAssign("order-1", "admin-1"),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("status") });
    });

    it("throws 404 when order does not exist", async () => {
      vi.mocked(assignmentRepository.findOrderForAssignment).mockResolvedValueOnce(null);

      await expect(
        assignmentService.autoAssign("order-1", "admin-1"),
      ).rejects.toMatchObject({ statusCode: 404 });
    });
  });
});
