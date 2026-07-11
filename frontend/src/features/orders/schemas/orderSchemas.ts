import { z } from "zod";

export const addressSchema = z.object({
  contactName: z.string().min(1, "Contact name is required"),
  phone: z.string().regex(/^(?:\+91)?[6-9]\d{9}$/, "Invalid Indian mobile number"),
  addressLine: z.string().min(1, "Address is required"),
  areaId: z.string().uuid("Please select a valid area"),
});

export const orderFormSchema = z.object({
  pickup: addressSchema,
  drop: addressSchema,
  packageDetails: z.object({
    length: z.number().positive("Must be positive"),
    width: z.number().positive("Must be positive"),
    height: z.number().positive("Must be positive"),
    actualWeight: z.number().positive("Must be positive"),
    orderType: z.enum(["B2B", "B2C"]),
    paymentType: z.enum(["PREPAID", "COD"]),
  }),
  customerId: z.string().uuid("Please select a customer").optional(),
});

export type OrderFormData = z.infer<typeof orderFormSchema>;
