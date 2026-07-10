import { z } from "zod";

// ─── Route Params ───────────────────────────────────────────────────────────

export const orderIdParamSchema = z.object({
  orderId: z
    .string({ required_error: "orderId is required" })
    .uuid("orderId must be a valid UUID"),
});

export type OrderIdParam = z.infer<typeof orderIdParamSchema>;

// ─── Manual Assignment Body ─────────────────────────────────────────────────

export const manualAssignSchema = z.object({
  agentId: z
    .string({ required_error: "agentId is required" })
    .uuid("agentId must be a valid UUID"),
});

export type ManualAssignInput = z.infer<typeof manualAssignSchema>;
