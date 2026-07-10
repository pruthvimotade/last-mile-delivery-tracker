import { randomUUID } from "crypto";
import type { OrderType, PaymentType } from "@prisma/client";
import { logger } from "../../config/logger.config";
import { ApiError } from "../../utils/ApiError";
import { pricingService } from "../pricing";
import { notificationService } from "../notification";
import { orderRepository } from "./order.repository";
import type {
  CreateOrderInput,
  PaginatedOrders,
  QuoteResponse,
} from "./order.types";
import type { ListOrdersQuery, QuoteInput } from "./order.validation";

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Generate a human-readable order number.
 * Format: ORD-<YYYYMMDD>-<short-uuid>
 */
function generateOrderNumber(): string {
  const date = new Date();
  const yyyymmdd = date.toISOString().slice(0, 10).replace(/-/g, "");
  const shortId = randomUUID().slice(0, 8).toUpperCase();
  return `ORD-${yyyymmdd}-${shortId}`;
}

// ─── Service ────────────────────────────────────────────────────────────────

export const orderService = {
  /**
   * Get a pricing quote without saving anything.
   * Delegates entirely to the Pricing Engine.
   */
  async quote(input: QuoteInput): Promise<QuoteResponse> {
    const pricing = await pricingService.calculate({
      pickupAreaId: input.pickupAreaId,
      dropAreaId: input.dropAreaId,
      length: input.length,
      width: input.width,
      height: input.height,
      actualWeight: input.actualWeight,
      orderType: input.orderType,
      paymentType: input.paymentType,
    });

    return { pricing };
  },

  /**
   * Create an order.
   * 1. Recalculate pricing server-side (never trust the client)
   * 2. Persist order + initial tracking event in a transaction
   */
  async create(input: CreateOrderInput, customerId: string) {
    // ── 1. Server-side pricing ──────────────────────────────────────────
    const pricing = await pricingService.calculate({
      pickupAreaId: input.pickupAreaId,
      dropAreaId: input.dropAreaId,
      length: input.length,
      width: input.width,
      height: input.height,
      actualWeight: input.actualWeight,
      orderType: input.orderType,
      paymentType: input.paymentType,
    });

    // ── 2. Create order ─────────────────────────────────────────────────
    const orderNumber = generateOrderNumber();

    const order = await orderRepository.createWithTracking({
      orderNumber,
      customerId,
      pickupAreaId: input.pickupAreaId,
      dropAreaId: input.dropAreaId,
      pickupAddress: input.pickupAddress,
      pickupContact: input.pickupContact,
      dropAddress: input.dropAddress,
      dropContact: input.dropContact,
      lengthCm: input.length,
      widthCm: input.width,
      heightCm: input.height,
      actualWeight: pricing.actualWeight,
      volumetricWeight: pricing.volumetricWeight,
      billableWeight: pricing.billableWeight,
      orderType: input.orderType as OrderType,
      paymentType: input.paymentType as PaymentType,
      calculatedPrice: pricing.finalPrice,
      description: input.description,
      specialInstructions: input.specialInstructions,
    });

    logger.info(
      { orderId: order.id, orderNumber, customerId, price: pricing.finalPrice },
      "Order created",
    );

    // Fire-and-forget notification
    void notificationService.sendOrderCreated(order.id);

    return order;
  },

  /**
   * Get complete order details by ID.
   */
  async getById(orderId: string) {
    const order = await orderRepository.findById(orderId);

    if (!order) {
      throw ApiError.notFound("Order not found");
    }

    return order;
  },

  /**
   * List orders with pagination and filters.
   */
  async list(query: ListOrdersQuery): Promise<PaginatedOrders> {
    const { orders, total } = await orderRepository.findMany({
      page: query.page,
      limit: query.limit,
      status: query.status,
      customerId: query.customerId,
    });

    return {
      orders,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    };
  },

  /**
   * Reschedule a failed order.
   * 1. Validate status is FAILED
   * 2. Insert Reschedule record & update status to PENDING
   * 3. Insert TrackingEvent
   * 4. Trigger auto-assignment
   * 5. Send notification
   */
  async rescheduleOrder(orderId: string, requestedDate: string, customerId: string) {
    const order = await orderRepository.findById(orderId);
    
    if (!order) {
      throw ApiError.notFound("Order not found");
    }

    if (order.customerId !== customerId) {
      throw ApiError.forbidden("You do not have permission to reschedule this order");
    }

    if (order.status !== "FAILED") {
      throw ApiError.badRequest(`Order cannot be rescheduled from status: ${order.status}`);
    }

    // Single transaction for Reschedule, Order status, and Tracking Event
    const result = await orderRepository.createRescheduleTransaction(
      orderId,
      new Date(requestedDate)
    );

    // Fire-and-forget: Notify customer of status update
    void notificationService.sendStatusUpdate(orderId);

    return result;
  },
};
