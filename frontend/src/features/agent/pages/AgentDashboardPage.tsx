import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../../contexts/AuthContext";
import { agentApi } from "../api/agentApi";
import type { OrderWithTracking } from "../../tracking/api/trackingApi";

import { AgentStatsCards } from "../components/AgentStatsCards";
import { AssignedOrdersTable } from "../components/AssignedOrdersTable";
import { OrderDetailsDrawer } from "../components/OrderDetailsDrawer";
import { StatusUpdateDialog } from "../components/StatusUpdateDialog";
import { Skeleton } from "../../../components/ui/skeleton";
import { Activity } from "lucide-react";

export function AgentDashboardPage() {
  const { user } = useAuth();
  const agentId = user?.id;

  const [selectedOrder, setSelectedOrder] = useState<OrderWithTracking | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"assigned" | "active" | "completed">("assigned");

  const { data: orders, isLoading, isError, error } = useQuery({
    queryKey: ["agentOrders", agentId],
    queryFn: () => agentApi.getAssignedOrders(agentId!),
    enabled: !!agentId,
    refetchInterval: 30000, // Refresh every 30s
  });

  const handleViewDetails = (order: OrderWithTracking) => {
    setSelectedOrder(order);
    setDrawerOpen(true);
  };

  const handleUpdateStatus = (order: OrderWithTracking) => {
    setSelectedOrder(order);
    setDialogOpen(true);
  };

  const filteredOrders = (orders || []).filter((order) => {
    if (activeTab === "assigned") {
      return order.status === "ASSIGNED";
    }
    if (activeTab === "active") {
      return ["PICKUP_ASSIGNED", "ARRIVED_AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(order.status);
    }
    if (activeTab === "completed") {
      return ["DELIVERED", "FAILED", "CANCELLED"].includes(order.status);
    }
    return true;
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div>
          <Skeleton className="h-8 w-48 mb-2" />
          <Skeleton className="h-4 w-96" />
        </div>
        <div className="grid gap-4 md:grid-cols-4">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
        </div>
        <Skeleton className="h-[400px] w-full rounded-xl" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
        <div className="bg-destructive/10 text-destructive p-4 rounded-full">
          <Activity className="h-8 w-8" />
        </div>
        <h2 className="text-2xl font-bold">Failed to load dashboard</h2>
        <p className="text-muted-foreground max-w-md">
          {error?.message || "There was an error communicating with the dispatch server."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Agent Dashboard</h1>
        <p className="text-muted-foreground">Manage your assignments and update delivery statuses.</p>
      </div>

      <AgentStatsCards orders={orders || []} />

      <div>
        <div className="flex border-b border-border space-x-6 mb-6">
          <button
            onClick={() => setActiveTab("assigned")}
            className={`pb-2 text-sm font-semibold border-b-2 transition-all ${
              activeTab === "assigned"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Assigned Orders ({orders?.filter(o => o.status === "ASSIGNED").length || 0})
          </button>
          <button
            onClick={() => setActiveTab("active")}
            className={`pb-2 text-sm font-semibold border-b-2 transition-all ${
              activeTab === "active"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Active Deliveries ({orders?.filter(o => ["PICKUP_ASSIGNED", "ARRIVED_AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(o.status)).length || 0})
          </button>
          <button
            onClick={() => setActiveTab("completed")}
            className={`pb-2 text-sm font-semibold border-b-2 transition-all ${
              activeTab === "completed"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Completed ({orders?.filter(o => ["DELIVERED", "FAILED", "CANCELLED"].includes(o.status)).length || 0})
          </button>
        </div>
        <AssignedOrdersTable 
          orders={filteredOrders} 
          agentId={agentId!} 
          onViewDetails={handleViewDetails}
          onUpdateStatus={handleUpdateStatus}
        />
      </div>

      <OrderDetailsDrawer 
        order={selectedOrder} 
        open={drawerOpen} 
        onOpenChange={setDrawerOpen} 
      />

      <StatusUpdateDialog 
        order={selectedOrder} 
        open={dialogOpen} 
        onOpenChange={setDialogOpen} 
      />
    </div>
  );
}
