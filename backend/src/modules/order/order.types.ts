import type { OrderStatus, OrderType, PaymentType } from "@prisma/client";
import type { Decimal } from "@prisma/client/runtime/library";
import type { PricingBreakdown } from "../pricing";

// ─── Service Input ──────────────────────────────────────────────────────────

export interface CreateOrderInput {
  pickupAreaId: string;
  dropAreaId: string;
  pickupAddress: string;
  pickupContact: string;
  dropAddress: string;
  dropContact: string;
  length: number;
  width: number;
  height: number;
  actualWeight: number;
  orderType: "B2B" | "B2C";
  paymentType: "PREPAID" | "COD";
  description?: string;
  specialInstructions?: string;
}

export interface ListOrdersQuery {
  page: number;
  limit: number;
  status?: OrderStatus;
  customerId?: string;
}

// ─── Repository Types ───────────────────────────────────────────────────────

export interface OrderCreateData {
  orderNumber: string;
  customerId: string;
  pickupAreaId: string;
  dropAreaId: string;
  pickupAddress: string;
  pickupContact: string;
  dropAddress: string;
  dropContact: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  actualWeight: Decimal;
  volumetricWeight: Decimal;
  billableWeight: Decimal;
  orderType: OrderType;
  paymentType: PaymentType;
  calculatedPrice: Decimal;
  description?: string;
  specialInstructions?: string;
}

// ─── Service Output ─────────────────────────────────────────────────────────

export interface QuoteResponse {
  pricing: PricingBreakdown;
}

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  orderType: OrderType;
  paymentType: PaymentType;
  calculatedPrice: Decimal;
  actualWeight: Decimal;
  billableWeight: Decimal;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaginatedOrders {
  orders: OrderSummary[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
