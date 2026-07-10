import { useState } from "react";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AxiosError } from "axios";

import { orderFormSchema, type OrderFormData } from "../schemas/orderSchemas";
import { orderApi, type CalculatePriceResponse } from "../api/orderApi";
import { PickupDetailsCard, DropDetailsCard } from "../components/AddressDetailsCards";
import { PackageDetailsCard } from "../components/PackageDetailsCard";
import { PricingSummaryCard } from "../components/PricingSummaryCard";
import { OrderConfirmationDialog } from "../components/OrderConfirmationDialog";
import { Button } from "../../../components/ui/button";

export function CreateOrderPage() {
  const navigate = useNavigate();
  
  const [pricingSummary, setPricingSummary] = useState<CalculatePriceResponse["data"] | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const methods = useForm<OrderFormData>({
    resolver: zodResolver(orderFormSchema),
    defaultValues: {
      packageDetails: {
        orderType: "B2C",
        paymentType: "PREPAID",
      },
    },
    mode: "onChange"
  });

  const { handleSubmit, getValues, formState: { isValid } } = methods;

  const calculateMutation = useMutation({
    mutationFn: orderApi.calculatePrice,
    onSuccess: (data) => {
      setPricingSummary(data.data);
      setGlobalError(null);
    },
    onError: (error: AxiosError<{ message?: string }>) => {
      setGlobalError(error.response?.data?.message || "Failed to calculate price");
      setPricingSummary(null);
    }
  });

  const createMutation = useMutation({
    mutationFn: orderApi.createOrder,
    onSuccess: (data) => {
      // Redirect to tracking page
      navigate(`/tracking/${data.data.id}`);
    },
    onError: (error: AxiosError<{ message?: string }>) => {
      setGlobalError(error.response?.data?.message || "Failed to create order");
      setShowConfirm(false);
    }
  });

  const handleCalculate = async () => {
    const valid = await methods.trigger();
    if (!valid) return;

    const data = getValues();
    calculateMutation.mutate({
      pickupAreaId: data.pickup.areaId,
      dropAreaId: data.drop.areaId,
      length: data.packageDetails.length,
      width: data.packageDetails.width,
      height: data.packageDetails.height,
      actualWeight: data.packageDetails.actualWeight,
      orderType: data.packageDetails.orderType,
      paymentType: data.packageDetails.paymentType,
    });
  };

  const onFinalSubmit = () => {
    const data = getValues();
    createMutation.mutate({
      pickupAreaId: data.pickup.areaId,
      dropAreaId: data.drop.areaId,
      pickupAddress: data.pickup.addressLine,
      pickupContact: `${data.pickup.contactName} - ${data.pickup.phone}`,
      dropAddress: data.drop.addressLine,
      dropContact: `${data.drop.contactName} - ${data.drop.phone}`,
      length: data.packageDetails.length,
      width: data.packageDetails.width,
      height: data.packageDetails.height,
      actualWeight: data.packageDetails.actualWeight,
      orderType: data.packageDetails.orderType,
      paymentType: data.packageDetails.paymentType,
    });
  };

  const onPreSubmit = (_data: OrderFormData) => {
    if (!pricingSummary) {
      handleCalculate();
      return;
    }
    setShowConfirm(true);
  };

  return (
    <FormProvider {...methods}>
      <form onSubmit={handleSubmit(onPreSubmit)} className="space-y-6 pb-24">
        
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Create Order</h1>
            <p className="text-muted-foreground">Fill in the details to generate a shipping quote.</p>
          </div>
          {pricingSummary && (
            <Button type="submit" size="lg" className="hidden lg:flex">
              Confirm & Create Order
            </Button>
          )}
        </div>

        {globalError && (
          <div className="p-4 bg-destructive/10 text-destructive border border-destructive/20 rounded-md text-sm font-medium">
            {globalError}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-3 lg:gap-8 items-start">
          
          {/* Left Column: Form Sections */}
          <div className="lg:col-span-2 space-y-6">
            <PickupDetailsCard />
            <DropDetailsCard />
            <PackageDetailsCard />
          </div>

          {/* Right Column: Sticky Summary */}
          <div className="lg:col-span-1">
            <PricingSummaryCard 
              summary={pricingSummary}
              onCalculate={handleCalculate}
              isLoading={calculateMutation.isPending}
              canCalculate={isValid}
            />

            {/* Mobile Submit Button */}
            {pricingSummary && (
              <Button type="submit" size="lg" className="w-full mt-6 lg:hidden">
                Confirm & Create Order
              </Button>
            )}
          </div>
        </div>
      </form>

      <OrderConfirmationDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        summary={pricingSummary}
        paymentType={methods.getValues("packageDetails.paymentType")}
        onConfirm={onFinalSubmit}
        isConfirming={createMutation.isPending}
      />
    </FormProvider>
  );
}
