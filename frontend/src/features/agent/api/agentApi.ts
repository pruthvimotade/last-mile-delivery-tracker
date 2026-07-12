import { api } from "../../../api/axios";
import type { OrderWithTracking } from "../../tracking/api/trackingApi";
import type { OrderStatus } from "../../tracking/api/trackingApi";

export interface PaginatedOrders {
  orders: { id: string; status: OrderStatus }[];
  total: number;
}

export const agentApi = {
  /**
   * Complex N+1 fetch strategy because the backend has no `agentId` filter for /orders 
   * and the summary doesn't contain assignment data.
   */
  getAssignedOrders: async (_agentId?: string): Promise<OrderWithTracking[]> => {
    const { data: { data: response } } = await api.get<{ data: PaginatedOrders }>("/orders", {
      params: { limit: 100, page: 1 }
    });
    return (response.orders || []) as unknown as OrderWithTracking[];
  },

  updateOrderStatus: async (orderId: string, status: OrderStatus, description: string): Promise<any> => {
    const { data } = await api.patch(`/tracking/${orderId}/status`, {
      status,
      description,
    });
    return data;
  }
};
