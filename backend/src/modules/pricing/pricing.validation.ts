import { z } from "zod";

export const calculatePriceSchema = z.object({
  pickupAreaId: z
    .string({ required_error: "pickupAreaId is required" })
    .uuid("pickupAreaId must be a valid UUID"),
  dropAreaId: z
    .string({ required_error: "dropAreaId is required" })
    .uuid("dropAreaId must be a valid UUID"),
  length: z
    .number({ required_error: "length is required" })
    .positive("length must be positive"),
  width: z
    .number({ required_error: "width is required" })
    .positive("width must be positive"),
  height: z
    .number({ required_error: "height is required" })
    .positive("height must be positive"),
  actualWeight: z
    .number({ required_error: "actualWeight is required" })
    .positive("actualWeight must be positive"),
  orderType: z.enum(["B2B", "B2C"], {
    required_error: "orderType is required",
    invalid_type_error: "orderType must be B2B or B2C",
  }),
  paymentType: z.enum(["PREPAID", "COD"], {
    required_error: "paymentType is required",
    invalid_type_error: "paymentType must be PREPAID or COD",
  }),
});

export type CalculatePriceInput = z.infer<typeof calculatePriceSchema>;
