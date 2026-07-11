/**
 * DECIMAL STRATEGY:
 * Prices and billable weights stay as Decimal values through calculation and order
 * persistence. Native numbers are only created by calculate() for quote responses.
 * Currency is rounded half-up to paise and weights to three decimal places.
 */
import type { OrderType, RateType } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { logger } from "../../config/logger.config";
import { ApiError } from "../../utils/ApiError";
import { pricingRepository } from "./pricing.repository";
import type {
  CalculatePriceInput,
  PricingCalculation,
  PricingBreakdown,
  ZoneType,
} from "./pricing.types";

// ─── Constants ──────────────────────────────────────────────────────────────

/** Divisor for volumetric weight: (L × W × H) / DIVISOR */
const VOLUMETRIC_DIVISOR = 5000;
const WEIGHT_DECIMAL_PLACES = 3;
const CURRENCY_DECIMAL_PLACES = 2;

// ─── Service ────────────────────────────────────────────────────────────────

export const pricingService = {
  /**
   * Calculate a quote for an HTTP response.
   * This is the only public path that converts exact Decimal values to numbers.
   */
  async calculate(input: CalculatePriceInput): Promise<PricingBreakdown> {
    return toPricingBreakdown(await calculatePrecisely(input));
  },

  /** Calculate exact values for order creation and Prisma persistence. */
  async calculateForOrder(input: CalculatePriceInput): Promise<PricingCalculation> {
    return calculatePrecisely(input);
  },

  /** Resolve an active Area by pincode. */
  async resolveAreaByPincode(pincode: string): Promise<any> {
    return pricingRepository.findAreaByPincode(pincode);
  },
};

async function calculatePrecisely(input: CalculatePriceInput): Promise<PricingCalculation> {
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
    // ── 1. Fetch areas ──────────────────────────────────────────────────
    const [pickupArea, dropArea] = await Promise.all([
      input.pickupAreaId
        ? pricingRepository.findAreaWithZone(input.pickupAreaId)
        : input.pickupPincode
        ? pricingRepository.findAreaByPincode(input.pickupPincode)
        : null,
      input.dropAreaId
        ? pricingRepository.findAreaWithZone(input.dropAreaId)
        : input.dropPincode
        ? pricingRepository.findAreaByPincode(input.dropPincode)
        : null,
    ]);

    if (!pickupArea) {
      throw ApiError.badRequest(
        input.pickupPincode
          ? `Sorry, we currently do not provide delivery services to the pickup location (Pincode: ${input.pickupPincode}).`
          : "Pickup area not found or inactive"
      );
    }
    if (!dropArea) {
      throw ApiError.badRequest(
        input.dropPincode
          ? `Sorry, we currently do not provide delivery services to the drop location (Pincode: ${input.dropPincode}).`
          : "Drop area not found or inactive"
      );
    }

    // ── 2. Zone classification ──────────────────────────────────────────
    const pickupZone = pickupArea.zone;
    const dropZone = dropArea.zone;

    const zoneType: ZoneType =
      pickupZone.id === dropZone.id ? "INTRA_ZONE" : "INTER_ZONE";

    // ── 3. Volumetric weight ────────────────────────────────────────────
    const length = decimalFromInput(input.length).toDecimalPlaces(2);
    const width = decimalFromInput(input.width).toDecimalPlaces(2);
    const height = decimalFromInput(input.height).toDecimalPlaces(2);
    const actualWeight = decimalFromInput(input.actualWeight).toDecimalPlaces(
      WEIGHT_DECIMAL_PLACES,
    );
    const volumetricWeight = length
      .mul(width)
      .mul(height)
      .div(VOLUMETRIC_DIVISOR)
      .toDecimalPlaces(WEIGHT_DECIMAL_PLACES);

    // ── 4. Billable weight ──────────────────────────────────────────────
    const billableWeight = Decimal.max(actualWeight, volumetricWeight).toDecimalPlaces(
      WEIGHT_DECIMAL_PLACES,
    );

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
        `No rate card available for ${zoneType} ${input.orderType} delivery with weight ${billableWeight.toFixed(WEIGHT_DECIMAL_PLACES)} kg`,
      );
    }

    // ── 6. Price calculation ────────────────────────────────────────────
    const basePrice = rateCard.basePrice;
    const perUnitPrice = rateCard.perUnitPrice ?? new Decimal(0);
    const codSurcharge = rateCard.codSurcharge;

    // Base + weight-based component
    const weightCharge = perUnitPrice.mul(billableWeight);
    const subtotal = basePrice
      .add(weightCharge)
      .toDecimalPlaces(CURRENCY_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);

    // COD surcharge (only for COD payments)
    const codCharge = input.paymentType === "COD" ? codSurcharge : new Decimal(0);

    const finalPrice = subtotal
      .add(codCharge)
      .toDecimalPlaces(CURRENCY_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);

    logger.info(
      {
        pickupZone: pickupZone.code,
        dropZone: dropZone.code,
        zoneType,
        billableWeight: billableWeight.toString(),
        rateCard: rateCard.name,
        finalPrice: finalPrice.toString(),
      },
      "Price calculated",
    );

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
      actualWeight,
      volumetricWeight,
      billableWeight,
      basePrice: subtotal,
      codCharge,
      finalPrice,
    };
}

function decimalFromInput(value: number): Decimal {
  return new Decimal(value.toString());
}

function toPricingBreakdown(calculation: PricingCalculation): PricingBreakdown {
  return {
    ...calculation,
    actualWeight: calculation.actualWeight.toNumber(),
    volumetricWeight: calculation.volumetricWeight.toNumber(),
    billableWeight: calculation.billableWeight.toNumber(),
    basePrice: calculation.basePrice.toNumber(),
    codCharge: calculation.codCharge.toNumber(),
    finalPrice: calculation.finalPrice.toNumber(),
  };
}
