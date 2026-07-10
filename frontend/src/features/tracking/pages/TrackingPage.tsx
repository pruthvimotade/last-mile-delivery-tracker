import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { trackingApi } from "../api/trackingApi";
import { TrackingStatusCard } from "../components/TrackingStatusCard";
import { OrderSummaryCard } from "../components/OrderSummaryCard";
import { TrackingTimeline } from "../components/TrackingTimeline";
import { RescheduleDeliveryCard } from "../components/RescheduleDeliveryCard";
import { TrackingMap } from "../components/TrackingMap";
import { Skeleton } from "../../../components/ui/skeleton";
import { Card, CardHeader, CardTitle, CardContent } from "../../../components/ui/card";
import { Activity } from "lucide-react";

export function TrackingPage() {
  const { orderId } = useParams<{ orderId: string }>();

  const { data: order, isLoading, isError, error } = useQuery({
    queryKey: ["tracking", orderId],
    queryFn: () => trackingApi.getOrderWithTracking(orderId!),
    enabled: !!orderId,
    refetchInterval: 30000, // Poll every 30 seconds for live updates
  });

  if (isLoading) {
    return (
      <div className="space-y-6 max-w-5xl mx-auto pb-12">
        <Skeleton className="h-[200px] w-full rounded-xl" />
        <Skeleton className="h-[300px] w-full rounded-xl" />
        <Skeleton className="h-[400px] w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !order) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
        <div className="bg-destructive/10 text-destructive p-4 rounded-full">
          <Activity className="h-8 w-8" />
        </div>
        <h2 className="text-2xl font-bold">Failed to load tracking data</h2>
        <p className="text-muted-foreground max-w-md">
          {error?.message || "The order could not be found or you do not have permission to view it."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-24">
      
      {/* Top Section */}
      <section className="space-y-6">
        <TrackingStatusCard order={order} />
        {order.status === "FAILED" && (
          <RescheduleDeliveryCard orderId={order.id} />
        )}
      </section>

      {/* Middle Section */}
      <section className="grid md:grid-cols-2 gap-6">
        <OrderSummaryCard order={order} />
        <Card className="flex flex-col h-full">
          <CardHeader className="border-b bg-muted/30 pb-4">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Activity className="h-5 w-5 text-primary" />
              Live Map
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 flex-1">
            <TrackingMap 
              status={order.status}
              pickupLat={Number(order.pickupArea?.latitude) || 18.95}
              pickupLng={Number(order.pickupArea?.longitude) || 72.83}
              dropLat={Number(order.dropArea?.latitude) || 19.1}
              dropLng={Number(order.dropArea?.longitude) || 72.9}
            />
          </CardContent>
        </Card>
      </section>

      {/* Bottom Section */}
      <section>
        <Card>
          <CardHeader className="border-b bg-muted/30 pb-4 mb-6">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Activity className="h-5 w-5 text-primary" />
              Tracking Timeline
            </CardTitle>
          </CardHeader>
          <CardContent>
            {order.trackingEvents && order.trackingEvents.length > 0 ? (
              <TrackingTimeline events={order.trackingEvents} />
            ) : (
              <p className="text-center text-muted-foreground py-10">
                No tracking events found for this order yet.
              </p>
            )}
          </CardContent>
        </Card>
      </section>
      
    </div>
  );
}
