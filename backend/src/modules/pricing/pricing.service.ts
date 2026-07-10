/**
 * DECIMAL STRATEGY:
 * To ensure money precision and align with the Indian currency system (Rupees/Paise),
 * all internal money calculations use Prisma's Decimal (decimal.js). We avoid native 
 * JS Numbers during calculation to prevent floating-point errors, and only convert 
 * to Number at the final API response boundary.
 */
import type { OrderType, RateType } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { logger } from "../../config/logger.config";
import { ApiError } from "../../utils/ApiError";
import { pricingRepository } from "./pricing.repository";
import type {
  CalculatePriceInput,
  PricingBreakdown,
  ZoneType,
} from "./pricing.types";

// ─── Constants ──────────────────────────────────────────────────────────────

/** Divisor for volumetric weight: (L × W × H) / DIVISOR */
const VOLUMETRIC_DIVISOR = 5000;

// ─── Service ────────────────────────────────────────────────────────────────

export const pricingService = {
  /**
   * Calculates the full pricing breakdown for a shipment.
   *
   * Steps:
   * 1. Validate & fetch both areas (with zones)
   * 2. Classify zone relationship (INTRA vs INTER)
   * 3. Calculate volumetric weight
   * 4. Determine billable weight
   * 5. Look up the matching rate card (by zone type + order type)
   * 6. Compute base price, COD surcharge, and final price
   */
  async calculate(input: CalculatePriceInput): Promise<PricingBreakdown> {
    // ── 1. Fetch areas ──────────────────────────────────────────────────
    const [pickupArea, dropArea] = await Promise.all([
      pricingRepository.findAreaWithZone(input.pickupAreaId),
      pricingRepository.findAreaWithZone(input.dropAreaId),
    ]);

    if (!pickupArea) {
      throw ApiError.badRequest("Pickup area not found or inactive");
    }
    if (!dropArea) {
      throw ApiError.badRequest("Drop area not found or inactive");
    }

    // ── 2. Zone classification ──────────────────────────────────────────
    const pickupZone = pickupArea.zone;
    const dropZone = dropArea.zone;

    const zoneType: ZoneType =
      pickupZone.id === dropZone.id ? "INTRA_ZONE" : "INTER_ZONE";

    // ── 3. Volumetric weight ────────────────────────────────────────────
    const volumetricWeight =
      (input.length * input.width * input.height) / VOLUMETRIC_DIVISOR;

    // ── 4. Billable weight ──────────────────────────────────────────────
    const billableWeight = Math.max(input.actualWeight, volumetricWeight);

    // ── 5. Rate card lookup (zone type + order type) ────────────────────
    const rateType = (zoneType === "INTRA_ZONE" ? "INTRA_ZONE" : "INTER_ZONE") as RateType;
    const orderType = input.orderType as OrderType;

    const rateCard = await pricingRepository.findMatchingRateCard(
      rateType,
      orderType,
      billableWeight,
    );

    if (!rateCard) {
      logger.warn(
        { rateType, orderType, billableWeight },
        "No active rate card found for zone type, order type, and weight",
      );
      throw ApiError.badRequest(
        `No rate card available for ${zoneType} ${input.orderType} delivery with weight ${billableWeight.toFixed(3)} kg`,
      );
    }

    // ── 6. Price calculation ────────────────────────────────────────────
    const basePrice = rateCard.basePrice;
    const perUnitPrice = rateCard.perUnitPrice ?? new Decimal(0);
    const codSurcharge = rateCard.codSurcharge;

    // Base + weight-based component
    const weightCharge = perUnitPrice.mul(billableWeight);
    const subtotal = basePrice.add(weightCharge);

    // COD surcharge (only for COD payments)
    const codCharge = input.paymentType === "COD" ? codSurcharge : new Decimal(0);

    const finalPrice = subtotal.add(codCharge);

    const subtotalNum = subtotal.toNumber();
    const codChargeNum = codCharge.toNumber();
    const finalPriceNum = finalPrice.toNumber();

    logger.info(
      {
        pickupZone: pickupZone.code,
        dropZone: dropZone.code,
        zoneType,
        billableWeight: +billableWeight.toFixed(3),
        rateCard: rateCard.name,
        finalPrice: finalPriceNum,
      },
      "Price calculated",
    );

    // ── 7. Build response ───────────────────────────────────────────────
    return {
      pickupZone: {
        id: pickupZone.id,
        name: pickupZone.name,
        code: pickupZone.code,
      },
      dropZone: {
        id: dropZone.id,
        name: dropZone.name,
        code: dropZone.code,
      },
      zoneType,
      actualWeight: +input.actualWeight.toFixed(3),
      volumetricWeight: +volumetricWeight.toFixed(3),
      billableWeight: +billableWeight.toFixed(3),
      basePrice: subtotalNum,
      codCharge: codChargeNum,
      finalPrice: finalPriceNum,
    };
  },
};
