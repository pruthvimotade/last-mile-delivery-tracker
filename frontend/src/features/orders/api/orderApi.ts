import { api } from "../../../api/axios";

export interface CalculatePricePayload {
  pickupAreaId: string;
  dropAreaId: string;
  length: number;
  width: number;
  height: number;
  actualWeight: number;
  orderType: "B2B" | "B2C";
  paymentType: "PREPAID" | "COD";
}

export interface CalculatePriceResponse {
  success: boolean;
  data: {
    pickupZone: string;
    dropZone: string;
    zoneType: string;
    actualWeight: number;
    volumetricWeight: number;
    billableWeight: number;
    basePrice: number;
    codSurcharge: number;
    finalPrice: number;
  }
}

export interface CreateOrderPayload extends CalculatePricePayload {
  pickupAddress: string;
  pickupContact: string;
  dropAddress: string;
  dropContact: string;
  description?: string;
  specialInstructions?: string;
}

export interface CreateOrderResponse {
  success: boolean;
  data: {
    id: string;
    orderNumber: string;
    status: string;
  }
}

export interface OrderItem {
  id: string;
  orderNumber: string;
  status: string;
  pickupAddress: string;
  dropAddress: string;
  orderType: string;
  paymentType: string;
  calculatedPrice: string | number;
  createdAt: string;
}

export interface GetOrdersResponse {
  success: boolean;
  data: {
    orders: OrderItem[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }
}

export interface GetOrdersParams {
  page?: number;
  limit?: number;
  status?: string;
}

export const orderApi = {
  calculatePrice: async (payload: CalculatePricePayload): Promise<CalculatePriceResponse> => {
    const response = await api.post<CalculatePriceResponse>("/pricing/calculate", payload);
    return response.data;
  },
  
  createOrder: async (payload: CreateOrderPayload): Promise<CreateOrderResponse> => {
    const response = await api.post<CreateOrderResponse>("/orders", payload);
    return response.data;
  },

  getOrders: async (params?: GetOrdersParams): Promise<GetOrdersResponse> => {
    const response = await api.get<GetOrdersResponse>("/orders", { params });
    return response.data;
  }
};
