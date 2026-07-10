import type { Decimal } from "@prisma/client/runtime/library";

// ─── Zone Classification ───────────────────────────────────────────────────

export type ZoneType = "INTRA_ZONE" | "INTER_ZONE";

// ─── Service Input ──────────────────────────────────────────────────────────

export interface CalculatePriceInput {
  pickupAreaId: string;
  dropAreaId: string;
  length: number;
  width: number;
  height: number;
  actualWeight: number;
  orderType: "B2B" | "B2C";
  paymentType: "PREPAID" | "COD";
}

// ─── Service Output ─────────────────────────────────────────────────────────

export interface PricingBreakdown {
  pickupZone: {
    id: string;
    name: string;
    code: string;
  };
  dropZone: {
    id: string;
    name: string;
    code: string;
  };
  zoneType: ZoneType;
  actualWeight: number;
  volumetricWeight: number;
  billableWeight: number;
  basePrice: number;
  codCharge: number;
  finalPrice: number;
}

// ─── Repository Types ───────────────────────────────────────────────────────

export interface AreaWithZone {
  id: string;
  name: string;
  code: string;
  pincode: string;
  zone: {
    id: string;
    name: string;
    code: string;
  };
}

export interface RateCardMatch {
  id: string;
  name: string;
  basePrice: Decimal;
  perUnitPrice: Decimal | null;
  minWeight: Decimal | null;
  maxWeight: Decimal | null;
  codSurcharge: Decimal;
}
