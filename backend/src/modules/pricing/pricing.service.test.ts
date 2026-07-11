import { describe, it, expect, vi, beforeEach } from "vitest";
import { pricingService } from "./pricing.service";
import { pricingRepository } from "./pricing.repository";

// Mock the repository
vi.mock("./pricing.repository", () => ({
  pricingRepository: {
    findAreaWithZone: vi.fn(),
    findAreaByPincode: vi.fn(),
    findMatchingRateCard: vi.fn(),
  },
}));

// Mock Google Maps API
vi.mock("../../lib/googleMaps", () => ({
  getGoogleRoadDistance: vi.fn().mockResolvedValue({ distanceKm: 10, durationSeconds: 600 }),
}));

vi.mock("../../config/logger.config", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const ZONE_A = { id: "zone-a", name: "Zone A", code: "ZA" };
const ZONE_B = { id: "zone-b", name: "Zone B", code: "ZB" };

const AREA_A = {
  id: "area-1",
  name: "Area A",
  code: "AREA-A",
  pincode: "400001",
  zone: { id: ZONE_A.id, name: ZONE_A.name, code: ZONE_A.code },
};

const AREA_B = {
  id: "area-2",
  name: "Area B",
  code: "AREA-B",
  pincode: "400002",
  zone: { id: ZONE_B.id, name: ZONE_B.name, code: ZONE_B.code },
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("pricingService.calculate", () => {
  it("calculates distance-based price correctly for prepaid order", async () => {
    vi.mocked(pricingRepository.findAreaWithZone)
      .mockResolvedValueOnce(AREA_A)
      .mockResolvedValueOnce(AREA_A);

    const result = await pricingService.calculate({
      pickupAreaId: "area-1",
      dropAreaId: "area-2",
      length: 10,
      width: 10,
      height: 10,
      actualWeight: 5,
      orderType: "B2B",
      paymentType: "PREPAID",
      pickupLatitude: 19.076,
      pickupLongitude: 72.877,
      dropLatitude: 19.123,
      dropLongitude: 72.901,
    });

    expect(result.zoneType).toBe("INTRA_ZONE");
    expect(result.billableWeight).toBe(5);
    expect(result.codCharge).toBe(0);
    // Weight base: 5kg -> base=65. Distance: 10km -> multiplier=1.2. subtotal = 65 * 1.2 = 78.
    expect(result.basePrice).toBe(78);
    expect(result.finalPrice).toBe(78);
  });

  it("calculates distance-based price correctly for COD order with B2C", async () => {
    vi.mocked(pricingRepository.findAreaWithZone)
      .mockResolvedValueOnce(AREA_A)
      .mockResolvedValueOnce(AREA_B);

    const result = await pricingService.calculate({
      pickupAreaId: "area-1",
      dropAreaId: "area-3",
      length: 20,
      width: 20,
      height: 20,
      actualWeight: 2,
      orderType: "B2C",
      paymentType: "COD",
      pickupLatitude: 19.076,
      pickupLongitude: 72.877,
      dropLatitude: 19.123,
      dropLongitude: 72.901,
    });

    expect(result.zoneType).toBe("INTER_ZONE");
    expect(result.billableWeight).toBe(2);
    expect(result.codCharge).toBe(50);
    // Weight base: 2kg -> base=50. Distance: 10km -> multiplier=1.2. subtotal = 50 * 1.2 = 60. Final = 60 + 50 = 110.
    expect(result.basePrice).toBe(60);
    expect(result.finalPrice).toBe(110);
  });

  it("chooses volumetric weight when volumetric is larger", async () => {
    vi.mocked(pricingRepository.findAreaWithZone)
      .mockResolvedValueOnce(AREA_A)
      .mockResolvedValueOnce(AREA_A);

    // Volumetric weight: 50 * 50 * 40 / 5000 = 20kg. Actual: 2kg. Volumetric wins.
    const result = await pricingService.calculate({
      pickupAreaId: "area-1",
      dropAreaId: "area-2",
      length: 50,
      width: 50,
      height: 40,
      actualWeight: 2,
      orderType: "B2B",
      paymentType: "PREPAID",
      pickupLatitude: 19.076,
      pickupLongitude: 72.877,
      dropLatitude: 19.123,
      dropLongitude: 72.901,
    });

    expect(result.volumetricWeight).toBe(20);
    expect(result.actualWeight).toBe(2);
    expect(result.billableWeight).toBe(20);
    // Weight base: 20kg -> base=150. Distance: 10km -> multiplier=1.2. subtotal = 150 * 1.2 = 180.
    expect(result.basePrice).toBe(180);
    expect(result.finalPrice).toBe(180);
  });

  it("handles missing pickup/drop areas gracefully without throwing", async () => {
    vi.mocked(pricingRepository.findAreaWithZone)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    const result = await pricingService.calculate({
      pickupAreaId: "bad-area-1",
      dropAreaId: "bad-area-2",
      length: 10,
      width: 10,
      height: 10,
      actualWeight: 1,
      orderType: "B2B",
      paymentType: "PREPAID",
      pickupLatitude: 19.076,
      pickupLongitude: 72.877,
      dropLatitude: 19.123,
      dropLongitude: 72.901,
    });

    expect(result.zoneType).toBe("DISTANCE_BASED");
    expect(result.pickupZone).toBeUndefined();
    expect(result.dropZone).toBeUndefined();
    // Weight base: 1kg -> base=40. Distance: 10km -> multiplier=1.2. subtotal = 40 * 1.2 = 48.
    expect(result.basePrice).toBe(48);
    expect(result.finalPrice).toBe(48);
  });
});
