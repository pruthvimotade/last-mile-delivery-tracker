import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../../components/ui/table";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Eye, Edit } from "lucide-react";
import type { OrderWithTracking } from "../../tracking/api/trackingApi";

interface AssignedOrdersTableProps {
  orders: OrderWithTracking[];
  agentId: string;
  onViewDetails: (order: OrderWithTracking) => void;
  onUpdateStatus: (order: OrderWithTracking) => void;
}

export function AssignedOrdersTable({ orders, agentId, onViewDetails, onUpdateStatus }: AssignedOrdersTableProps) {
  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center border rounded-md bg-muted/20">
        <div className="bg-primary/10 p-4 rounded-full mb-4">
          <Package className="h-8 w-8 text-primary" />
        </div>
        <h3 className="text-xl font-bold">No Active Assignments</h3>
        <p className="text-muted-foreground mt-2 max-w-sm">
          You currently have no orders assigned to you. When the dispatch team assigns orders, they will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="border rounded-md bg-background">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Order Number</TableHead>
            <TableHead>Customer</TableHead>
            <TableHead>Pickup Area</TableHead>
            <TableHead>Drop Area</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Score</TableHead>
            <TableHead>Assigned Time</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {orders.map((order) => {
            // Find the specific assignment record for this agent
            const assignment = order.assignments?.find(a => a.agent.id === agentId);
            const assignedTime = assignment ? new Date((assignment as any).assignedAt || order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "N/A";
            const score = assignment ? Number((assignment as any).assignmentScore || 0).toFixed(1) : "N/A";
            
            const isFinished = order.status === "DELIVERED" || order.status === "FAILED" || order.status === "CANCELLED";

            return (
              <TableRow key={order.id}>
                <TableCell className="font-medium">{order.orderNumber}</TableCell>
                <TableCell>{order.customer.name}</TableCell>
                <TableCell>{order.pickupArea?.name || 'N/A'}</TableCell>
                <TableCell>{order.dropArea?.name || 'N/A'}</TableCell>
                <TableCell>
                  <Badge variant={isFinished ? "secondary" : "default"}>
                    {order.status.replace(/_/g, " ")}
                  </Badge>
                </TableCell>
                <TableCell>{score}</TableCell>
                <TableCell>{assignedTime}</TableCell>
                <TableCell className="text-right space-x-2">
                  <Button variant="outline" size="sm" onClick={() => onViewDetails(order)}>
                    <Eye className="h-4 w-4 mr-1" />
                    View
                  </Button>
                  <Button 
                    variant="secondary" 
                    size="sm" 
                    onClick={() => onUpdateStatus(order)}
                    disabled={isFinished}
                  >
                    <Edit className="h-4 w-4 mr-1" />
                    Update
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// Ensure the icon is imported for the empty state
import { Package } from "lucide-react";
