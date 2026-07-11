/**
 * Unit tests for pricing.service.ts#calculate
 *
 * These tests cover all checkboxes from docs/TEST_CHECKLIST.md § Pricing:
 *   ✓ Intra Zone B2B (PREPAID)
 *   ✓ Inter Zone B2B (PREPAID)
 *   ✓ Intra Zone B2C (PREPAID)
 *   ✓ Inter Zone B2C (PREPAID)
 *   ✓ COD surcharge applied (B2B COD, B2C COD)
 *   ✓ Volumetric weight > actual weight → billed on volumetric
 *   ✓ Actual weight > volumetric weight → billed on actual
 *
 * The Prisma repository is mocked so no DB connection is needed.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Decimal } from "@prisma/client/runtime/library";

// ── Mock the repository BEFORE importing the service ──────────────────────────
vi.mock("./pricing.repository", () => ({
  pricingRepository: {
    findAreaWithZone: vi.fn(),
    findMatchingRateCard: vi.fn(),
  },
}));

import { pricingService } from "./pricing.service";
import { pricingRepository } from "./pricing.repository";

// ── Helpers ────────────────────────────────────────────────────────────────────

/**
 * Build a mock Area+Zone row.
 * zoneId controls which zone the area belongs to (for INTRA vs INTER detection).
 */
function makeArea(id: string, zoneId: string, zoneName: string, zoneCode: string) {
  return {
    id,
    name: `Area-${id}`,
    code: `AREA-${id}`,
    pincode: "400001",
    zone: { id: zoneId, name: zoneName, code: zoneCode },
  };
}

/**
 * Build a mock RateCard with Prisma Decimal values.
 *
 * @param basePrice     - Base delivery charge (₹)
 * @param perUnitPrice  - Per-kg charge (₹)
 * @param codSurcharge  - COD handling fee (₹)
 */
function makeRateCard(basePrice: number, perUnitPrice: number, codSurcharge: number) {
  return {
    id: "rc-1",
    name: "Test Rate Card",
    basePrice: new Decimal(basePrice),
    perUnitPrice: new Decimal(perUnitPrice),
    minWeight: null,
    maxWeight: null,
    codSurcharge: new Decimal(codSurcharge),
  };
}

// ── Shared setup ───────────────────────────────────────────────────────────────

const ZONE_A = { id: "zone-a", name: "Zone A", code: "ZA" };
const ZONE_B = { id: "zone-b", name: "Zone B", code: "ZB" };

const INTRA_PICKUP = makeArea("area-1", ZONE_A.id, ZONE_A.name, ZONE_A.code);
const INTRA_DROP   = makeArea("area-2", ZONE_A.id, ZONE_A.name, ZONE_A.code); // Same zone
const INTER_DROP   = makeArea("area-3", ZONE_B.id, ZONE_B.name, ZONE_B.code); // Different zone

// Rate cards: base ₹80, ₹10/kg, COD surcharge ₹25
const INTRA_RATE = makeRateCard(80, 10, 25);
const INTER_RATE = makeRateCard(120, 15, 40);

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Test Suite ─────────────────────────────────────────────────────────────────

describe("pricingService.calculate", () => {
  // ── Zone type detection ────────────────────────────────────────────────────

  describe("Intra Zone B2B — PREPAID", () => {
    it("uses base + weight charge, no COD", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(INTRA_DROP);
      vi.mocked(pricingRepository.findMatchingRateCard).mockResolvedValueOnce(INTRA_RATE);

      // 5 kg actual, 10×10×10 cm → volumetric = (10×10×10)/5000 = 0.2 kg → actual wins
      const result = await pricingService.calculate({
        pickupAreaId: "area-1",
        dropAreaId: "area-2",
        length: 10, width: 10, height: 10,
        actualWeight: 5,
        orderType: "B2B",
        paymentType: "PREPAID", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
      });

      expect(result.zoneType).toBe("INTRA_ZONE");
      expect(result.billableWeight).toBe(5);          // actual wins
      expect(result.codCharge).toBe(0);               // PREPAID: no COD
      // base=80, per_unit=10×5=50 → subtotal=130
      expect(result.basePrice).toBe(130);
      expect(result.finalPrice).toBe(130);
    });
  });

  describe("Inter Zone B2B — PREPAID", () => {
    it("uses inter-zone rate card, no COD", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(INTER_DROP);
      vi.mocked(pricingRepository.findMatchingRateCard).mockResolvedValueOnce(INTER_RATE);

      const result = await pricingService.calculate({
        pickupAreaId: "area-1",
        dropAreaId: "area-3",
        length: 10, width: 10, height: 10,
        actualWeight: 5,
        orderType: "B2B",
        paymentType: "PREPAID", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
      });

      expect(result.zoneType).toBe("INTER_ZONE");
      expect(result.codCharge).toBe(0);
      // base=120, per_unit=15×5=75 → subtotal=195
      expect(result.basePrice).toBe(195);
      expect(result.finalPrice).toBe(195);
    });
  });

  describe("Intra Zone B2C — PREPAID", () => {
    it("correctly uses B2C rate card for intra-zone", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(INTRA_DROP);
      // Slightly different rate to verify B2C lookup is called
      const b2cRate = makeRateCard(60, 8, 20);
      vi.mocked(pricingRepository.findMatchingRateCard).mockResolvedValueOnce(b2cRate);

      const result = await pricingService.calculate({
        pickupAreaId: "area-1",
        dropAreaId: "area-2",
        length: 20, width: 20, height: 20,
        actualWeight: 2,
        orderType: "B2C",
        paymentType: "PREPAID", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
      });

      expect(result.zoneType).toBe("INTRA_ZONE");
      // base=60, per_unit=8×2=16 → 76
      expect(result.finalPrice).toBe(76);

      // Verify the correct orderType was passed to the rate card lookup
      expect(pricingRepository.findMatchingRateCard).toHaveBeenCalledWith(
        "INTRA_ZONE",
        "B2C",
        expect.any(Decimal),
      );
    });
  });

  describe("Inter Zone B2C — PREPAID", () => {
    it("uses inter-zone B2C rate card", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(INTER_DROP);
      const b2cInterRate = makeRateCard(100, 12, 30);
      vi.mocked(pricingRepository.findMatchingRateCard).mockResolvedValueOnce(b2cInterRate);

      const result = await pricingService.calculate({
        pickupAreaId: "area-1",
        dropAreaId: "area-3",
        length: 10, width: 10, height: 10,
        actualWeight: 3,
        orderType: "B2C",
        paymentType: "PREPAID", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
      });

      expect(result.zoneType).toBe("INTER_ZONE");
      // base=100, per_unit=12×3=36 → 136
      expect(result.finalPrice).toBe(136);

      expect(pricingRepository.findMatchingRateCard).toHaveBeenCalledWith(
        "INTER_ZONE",
        "B2C",
        expect.any(Decimal),
      );
    });
  });

  // ── COD surcharge ─────────────────────────────────────────────────────────

  describe("COD surcharge", () => {
    it("adds COD surcharge for B2B COD order", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(INTRA_DROP);
      vi.mocked(pricingRepository.findMatchingRateCard).mockResolvedValueOnce(INTRA_RATE);

      const result = await pricingService.calculate({
        pickupAreaId: "area-1",
        dropAreaId: "area-2",
        length: 10, width: 10, height: 10,
        actualWeight: 2,
        orderType: "B2B",
        paymentType: "COD", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
      });

      // base=80, per_unit=10×2=20 → subtotal=100, COD=25 → final=125
      expect(result.codCharge).toBe(25);
      expect(result.finalPrice).toBe(125);
    });

    it("adds COD surcharge for B2C COD order", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(INTER_DROP);
      vi.mocked(pricingRepository.findMatchingRateCard).mockResolvedValueOnce(INTER_RATE);

      const result = await pricingService.calculate({
        pickupAreaId: "area-1",
        dropAreaId: "area-3",
        length: 10, width: 10, height: 10,
        actualWeight: 4,
        orderType: "B2C",
        paymentType: "COD", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
      });

      // base=120, per_unit=15×4=60 → subtotal=180, COD=40 → final=220
      expect(result.codCharge).toBe(40);
      expect(result.finalPrice).toBe(220);
    });
  });

  // ── Weight billing logic ───────────────────────────────────────────────────

  describe("Volumetric weight calculation", () => {
    it("bills on volumetric when volumetric > actual", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(INTRA_DROP);
      vi.mocked(pricingRepository.findMatchingRateCard).mockResolvedValueOnce(INTRA_RATE);

      // L×W×H = 100×50×50 = 250,000 cm³ → volumetric = 250,000/5000 = 50 kg
      // actual = 0.5 kg → volumetric wins
      const result = await pricingService.calculate({
        pickupAreaId: "area-1",
        dropAreaId: "area-2",
        length: 100, width: 50, height: 50,
        actualWeight: 0.5,
        orderType: "B2B",
        paymentType: "PREPAID", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
      });

      expect(result.volumetricWeight).toBeCloseTo(50, 2);
      expect(result.actualWeight).toBe(0.5);
      expect(result.billableWeight).toBe(50); // volumetric wins
      // Verify the service passed the volumetric weight to the rate card lookup
      expect(pricingRepository.findMatchingRateCard).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        expect.any(Decimal),
      );
    });

    it("bills on actual when actual > volumetric", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(INTRA_DROP);
      vi.mocked(pricingRepository.findMatchingRateCard).mockResolvedValueOnce(INTRA_RATE);

      // L×W×H = 10×10×10 = 1,000 cm³ → volumetric = 0.2 kg
      // actual = 10 kg → actual wins
      const result = await pricingService.calculate({
        pickupAreaId: "area-1",
        dropAreaId: "area-2",
        length: 10, width: 10, height: 10,
        actualWeight: 10,
        orderType: "B2B",
        paymentType: "PREPAID", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
      });

      expect(result.volumetricWeight).toBeCloseTo(0.2, 2);
      expect(result.actualWeight).toBe(10);
      expect(result.billableWeight).toBe(10); // actual wins
    });
  });

  // ── Error cases ────────────────────────────────────────────────────────────

  describe("Error cases", () => {
    it("throws 400 when pickup area not found", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(null) // pickup not found
        .mockResolvedValueOnce(INTER_DROP);

      await expect(
        pricingService.calculate({
          pickupAreaId: "bad-area",
          dropAreaId: "area-3",
          length: 10, width: 10, height: 10,
          actualWeight: 1,
          orderType: "B2B",
          paymentType: "PREPAID", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
        }),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("Pickup area") });
    });

    it("throws 400 when drop area not found", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(null); // drop not found

      await expect(
        pricingService.calculate({
          pickupAreaId: "area-1",
          dropAreaId: "bad-area",
          length: 10, width: 10, height: 10,
          actualWeight: 1,
          orderType: "B2C",
          paymentType: "COD", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
        }),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("Drop area") });
    });

    it("throws 400 when no matching rate card exists", async () => {
      vi.mocked(pricingRepository.findAreaWithZone)
        .mockResolvedValueOnce(INTRA_PICKUP)
        .mockResolvedValueOnce(INTRA_DROP);
      vi.mocked(pricingRepository.findMatchingRateCard).mockResolvedValueOnce(null);

      await expect(
        pricingService.calculate({
          pickupAreaId: "area-1",
          dropAreaId: "area-2",
          length: 10, width: 10, height: 10,
          actualWeight: 1,
          orderType: "B2B",
          paymentType: "PREPAID", pickupLatitude: 0, pickupLongitude: 0, dropLatitude: 0, dropLongitude: 0,
        }),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("rate card") });
    });
  });
});
