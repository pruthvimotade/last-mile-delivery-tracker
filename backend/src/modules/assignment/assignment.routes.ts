import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middlewares/validate.middleware";
import { authenticate, authorize } from "../auth";
import { autoAssign, manualAssign } from "./assignment.controller";
import { orderIdParamSchema, manualAssignSchema } from "./assignment.validation";

export const assignmentRouter = Router();

// All assignment routes require authentication + ADMIN role
assignmentRouter.use(authenticate, authorize("ADMIN"));

// POST /api/v1/assignments/auto/:orderId
assignmentRouter.post(
  "/auto/:orderId",
  validate(orderIdParamSchema, "params"),
  asyncHandler(autoAssign),
);

// POST /api/v1/assignments/manual/:orderId
assignmentRouter.post(
  "/manual/:orderId",
  validate(orderIdParamSchema, "params"),
  validate(manualAssignSchema),
  asyncHandler(manualAssign),
);
