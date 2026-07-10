import { api } from "../../../api/axios";
import type { OrderWithTracking, TrackingEvent } from "../../tracking/api/trackingApi";
import type { PaginatedOrders } from "../../agent/api/agentApi";

export interface AggregatedAdminData {
  stats: {
    todaysOrders: number;
    delivered: number;
    inTransit: number;
    failedDeliveries: number;
    availableAgents: number;
    revenue: number;
  };
  recentOrders: OrderWithTracking[];
  recentAssignments: any[];
  recentTracking: TrackingEvent[];
}

export const adminApi = {
  /**
   * Fetches the latest 100 orders and their full payloads to compute analytics
   * strictly using existing backend APIs without any mock data.
   */
  getDashboardData: async (): Promise<AggregatedAdminData> => {
    // 1. Fetch latest orders
    const { data: { data: summaryResponse } } = await api.get<{ data: PaginatedOrders }>("/orders", {
      params: { limit: 100, page: 1 }
    });

    if (!summaryResponse.orders || summaryResponse.orders.length === 0) {
      return {
        stats: { todaysOrders: 0, delivered: 0, inTransit: 0, failedDeliveries: 0, availableAgents: 0, revenue: 0 },
        recentOrders: [],
        recentAssignments: [],
        recentTracking: []
      };
    }

    // 2. Fetch full details for all orders
    const detailPromises = summaryResponse.orders.map(o => 
      api.get<{ data: OrderWithTracking }>(`/orders/${o.id}`)
    );
    
    const detailsResponses = await Promise.allSettled(detailPromises);
    
    const detailedOrders = detailsResponses
      .filter((result): result is PromiseFulfilledResult<any> => result.status === "fulfilled")
      .map(result => result.value.data.data as OrderWithTracking);

    // 3. Compute Stats
    const today = new Date().toDateString();
    
    let todaysOrders = 0;
    let delivered = 0;
    let inTransit = 0;
    let failedDeliveries = 0;
    let revenue = 0;
    
    const agentMap = new Map<string, string>(); // agentId -> latest status of their order

    const allAssignments: any[] = [];
    const allTrackingEvents: TrackingEvent[] = [];

    detailedOrders.forEach(order => {
      // Basic Stats
      if (new Date(order.createdAt).toDateString() === today) {
        todaysOrders++;
        // We only sum revenue for today's orders (or we could sum all, but "Revenue" usually means today's revenue in this context)
        revenue += Number(order.calculatedPrice || 0);
      }

      if (order.status === "DELIVERED") delivered++;
      else if (order.status === "FAILED") failedDeliveries++;
      else if (["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(order.status)) {
        inTransit++;
      }

      // Agents Map
      if (order.assignments && order.assignments.length > 0) {
        const latestAssignment = order.assignments[0];
        allAssignments.push({
          ...latestAssignment,
          orderNumber: order.orderNumber,
          orderId: order.id
        });
        
        // If the agent is assigned to a pending/transit order, they are BUSY.
        // We store the "worst" state. If they are busy, we mark them busy.
        const currentAgentStatus = agentMap.get(latestAssignment.agent.id);
        const isFinished = ["DELIVERED", "FAILED", "CANCELLED", "RETURNED"].includes(order.status);
        
        if (!isFinished) {
          agentMap.set(latestAssignment.agent.id, "BUSY");
        } else if (currentAgentStatus !== "BUSY") {
          agentMap.set(latestAssignment.agent.id, "AVAILABLE");
        }
      }

      // Tracking Map
      if (order.trackingEvents) {
        order.trackingEvents.forEach(event => {
          allTrackingEvents.push({
            ...event,
            // Tagging with order number for the UI feed
            metadata: { ...event.metadata, orderNumber: order.orderNumber }
          });
        });
      }
    });

    const availableAgents = Array.from(agentMap.values()).filter(status => status === "AVAILABLE").length;

    // Sort chronologically for feeds
    allAssignments.sort((a, b) => new Date(b.assignedAt || 0).getTime() - new Date(a.assignedAt || 0).getTime());
    allTrackingEvents.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return {
      stats: {
        todaysOrders,
        delivered,
        inTransit,
        failedDeliveries,
        availableAgents,
        revenue,
      },
      recentOrders: detailedOrders.slice(0, 5), // top 5
      recentAssignments: allAssignments.slice(0, 5), // top 5
      recentTracking: allTrackingEvents.slice(0, 5) // top 5
    };
  },

  autoAssign: async (orderId: string): Promise<any> => {
    const response = await api.post(`/assignments/auto/${orderId}`);
    return response.data;
  },

  manualAssign: async (orderId: string, payload: { agentId: string; assignmentScore?: number; reason?: string }): Promise<any> => {
    const response = await api.post(`/assignments/manual/${orderId}`, payload);
    return response.data;
  }
};
