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
  getAssignedOrders: async (agentId: string): Promise<OrderWithTracking[]> => {
    // 1. Fetch recent orders (limiting to 50 for realistic dashboard without blowing up the server)
    const { data: { data: summaryResponse } } = await api.get<{ data: PaginatedOrders }>("/orders", {
      params: { limit: 50, page: 1 }
    });

    if (!summaryResponse.orders || summaryResponse.orders.length === 0) {
      return [];
    }

    // 2. Fetch full details for all these orders in parallel
    const detailPromises = summaryResponse.orders.map(o => 
      api.get<{ data: OrderWithTracking }>(`/orders/${o.id}`)
    );
    
    const detailsResponses = await Promise.allSettled(detailPromises);
    
    // 3. Filter orders where this agent is assigned
    const assignedOrders = detailsResponses
      .filter((result): result is PromiseFulfilledResult<any> => result.status === "fulfilled")
      .map(result => result.value.data.data as OrderWithTracking)
      .filter(order => {
        // Find if this agent has an active assignment for this order
        return order.assignments?.some(a => a.agent.id === agentId);
      });

    return assignedOrders;
  },

  updateOrderStatus: async (orderId: string, status: OrderStatus, description: string): Promise<any> => {
    const { data } = await api.patch(`/tracking/${orderId}/status`, {
      status,
      description,
    });
    return data;
  }
};
