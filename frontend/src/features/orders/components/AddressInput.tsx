import { useFormContext } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Select } from "../../../components/ui/select";
import { GoogleAddressAutocomplete } from "../../../components/ui/GoogleAddressAutocomplete";
import type { OrderFormData } from "../schemas/orderSchemas";
import { orderApi } from "../api/orderApi";

interface AddressInputProps {
  type: "pickup" | "drop";
}



export function AddressInput({ type }: AddressInputProps) {
  const {
    register,
    setValue,
    watch,
    formState: { errors },
  } = useFormContext<OrderFormData>();

  const { data: areasData, isLoading } = useQuery({
    queryKey: ["areas"],
    queryFn: () => orderApi.getAreas(),
  });

  const areas = areasData?.data || [];
  const typeErrors = errors[type];

  const handleAddressSelect = (address: string, pincode?: string) => {
    setValue(`${type}.addressLine`, address, { shouldValidate: true });
    if (pincode) {
      const matchingArea = areas.find((a: any) => a.pincode === pincode);
      if (matchingArea) {
        setValue(`${type}.areaId`, matchingArea.id, { shouldValidate: true });
      }
    }
  };

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={`${type}.contactName`}>Contact Name</Label>
        <Input
          id={`${type}.contactName`}
          placeholder="Jane Doe"
          {...register(`${type}.contactName`)}
        />
        {typeErrors?.contactName && (
          <p className="text-sm text-destructive">{typeErrors.contactName.message as string}</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${type}.phone`}>Phone Number</Label>
        <Input
          id={`${type}.phone`}
          type="tel"
          placeholder="+919876543210"
          {...register(`${type}.phone`)}
        />
        {typeErrors?.phone && (
          <p className="text-sm text-destructive">{typeErrors.phone.message as string}</p>
        )}
      </div>

      <div className="space-y-2 sm:col-span-2">
        <GoogleAddressAutocomplete
          id={`${type}.addressLine`}
          label="Street Address"
          value={watch(`${type}.addressLine`) || ""}
          onChange={(val) => setValue(`${type}.addressLine`, val, { shouldValidate: true })}
          onSelectAddress={handleAddressSelect}
          placeholder="123 Main St, Apt 4B"
          error={typeErrors?.addressLine?.message as string}
        />
      </div>

      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor={`${type}.areaId`}>Area</Label>
        <Select id={`${type}.areaId`} {...register(`${type}.areaId`)} disabled={isLoading}>
          <option value="">{isLoading ? "Loading areas..." : "Select an area..."}</option>
          {areas.map((area) => (
            <option key={area.id} value={area.id}>
              {area.name} - {area.pincode}
            </option>
          ))}
        </Select>
        {typeErrors?.areaId && (
          <p className="text-sm text-destructive">{typeErrors.areaId.message}</p>
        )}
      </div>
    </div>
  );
}
