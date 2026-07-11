import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middlewares/validate.middleware";
import { authenticate, authorize } from "../auth";
import { autoAssign, manualAssign, reassign, getCandidates } from "./assignment.controller";
import { orderIdParamSchema, manualAssignSchema, reassignSchema } from "./assignment.validation";

export const assignmentRouter = Router();

// All assignment routes require authentication + ADMIN role
assignmentRouter.use(authenticate, authorize("ADMIN"));

// GET /api/v1/assignments/candidates/:orderId
assignmentRouter.get(
  "/candidates/:orderId",
  validate(orderIdParamSchema, "params"),
  asyncHandler(getCandidates),
);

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

// POST /api/v1/assignments/reassign/:orderId
assignmentRouter.post(
  "/reassign/:orderId",
  validate(orderIdParamSchema, "params"),
  validate(reassignSchema),
  asyncHandler(reassign),
);
