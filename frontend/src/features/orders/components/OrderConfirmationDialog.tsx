import type { CalculatePriceResponse } from "../api/orderApi";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../../../components/ui/dialog";
import { Button } from "../../../components/ui/button";
import { Loader2 } from "lucide-react";

interface OrderConfirmationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  summary: CalculatePriceResponse["data"] | null;
  paymentType?: "PREPAID" | "COD";
  onConfirm: () => void;
  isConfirming: boolean;
}

export function OrderConfirmationDialog({
  open,
  onOpenChange,
  summary,
  paymentType,
  onConfirm,
  isConfirming,
}: OrderConfirmationDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogHeader>
        <DialogTitle>Confirm Order Creation</DialogTitle>
        <DialogDescription>
          Please review the final amount before creating this order. This action cannot be undone.
        </DialogDescription>
      </DialogHeader>
      
      {summary && (
        <div className="py-6 flex flex-col items-center justify-center space-y-2 bg-muted/20 rounded-md border border-dashed">
          <span className="text-sm text-muted-foreground uppercase tracking-wider font-medium">Final Price</span>
          <span className="text-4xl font-bold text-primary">${summary.finalPrice.toFixed(2)}</span>
          <span className="text-xs text-muted-foreground mt-2">
            ({paymentType === "COD" ? "Cash on Delivery" : "Prepaid"})
          </span>
        </div>
      )}

      <DialogFooter>
        <Button
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={isConfirming}
        >
          Cancel
        </Button>
        <Button onClick={onConfirm} disabled={isConfirming}>
          {isConfirming && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Confirm & Create Order
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
