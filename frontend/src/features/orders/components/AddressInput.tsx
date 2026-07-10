import { useFormContext } from "react-hook-form";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Select } from "../../../components/ui/select";
import type { OrderFormData } from "../schemas/orderSchemas";

interface AddressInputProps {
  type: "pickup" | "drop";
}

// Temporary hardcoded areas for mocking purposes
export const MOCK_AREAS = [
  { id: "11111111-1111-1111-1111-111111111111", name: "Downtown / Central Zone" },
  { id: "22222222-2222-2222-2222-222222222222", name: "North Hills / North Zone" },
  { id: "33333333-3333-3333-3333-333333333333", name: "South Side / South Zone" },
];

export function AddressInput({ type }: AddressInputProps) {
  const {
    register,
    formState: { errors },
  } = useFormContext<OrderFormData>();

  const typeErrors = errors[type];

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
          <p className="text-sm text-destructive">{typeErrors.contactName.message}</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${type}.phone`}>Phone Number</Label>
        <Input
          id={`${type}.phone`}
          placeholder="+1234567890"
          {...register(`${type}.phone`)}
        />
        {typeErrors?.phone && (
          <p className="text-sm text-destructive">{typeErrors.phone.message}</p>
        )}
      </div>

      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor={`${type}.addressLine`}>Street Address</Label>
        <Input
          id={`${type}.addressLine`}
          placeholder="123 Main St, Apt 4B"
          {...register(`${type}.addressLine`)}
        />
        {typeErrors?.addressLine && (
          <p className="text-sm text-destructive">{typeErrors.addressLine.message}</p>
        )}
      </div>

      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor={`${type}.areaId`}>Area</Label>
        <Select id={`${type}.areaId`} {...register(`${type}.areaId`)}>
          <option value="">Select an area...</option>
          {MOCK_AREAS.map((area) => (
            <option key={area.id} value={area.id}>
              {area.name}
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
