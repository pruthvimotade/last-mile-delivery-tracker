import { api } from "../../../api/axios";
import type { PaginatedOrders } from "../../agent/api/agentApi";

export const dispatcherApi = {
  getPendingOrders: async () => {
    const response = await api.get<{ data: PaginatedOrders }>("/orders", {
      params: { status: "PENDING", limit: 50, page: 1 }
    });
    return response.data.data;
  },
  autoAssign: async (orderId: string) => {
    const response = await api.post(`/assignments/auto/${orderId}`);
    return response.data;
  }
};
