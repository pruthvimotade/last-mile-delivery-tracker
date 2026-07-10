import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middlewares/validate.middleware";
import { authenticate } from "../auth";
import { getQuote, createOrder, getOrderById, listOrders, rescheduleOrder } from "./order.controller";
import {
  quoteSchema,
  createOrderSchema,
  orderIdParamSchema,
  listOrdersQuerySchema,
  rescheduleOrderSchema,
} from "./order.validation";

export const orderRouter = Router();

// All order routes require authentication
orderRouter.use(authenticate);

// POST /api/v1/orders/quote
orderRouter.post("/quote", validate(quoteSchema), asyncHandler(getQuote));

// POST /api/v1/orders
orderRouter.post("/", validate(createOrderSchema), asyncHandler(createOrder));

// GET /api/v1/orders/:id
orderRouter.get(
  "/:id",
  validate(orderIdParamSchema, "params"),
  asyncHandler(getOrderById),
);

// GET /api/v1/orders
orderRouter.get("/", validate(listOrdersQuerySchema, "query"), asyncHandler(listOrders));

// POST /api/v1/orders/:id/reschedule
orderRouter.post(
  "/:id/reschedule",
  validate(orderIdParamSchema, "params"),
  validate(rescheduleOrderSchema, "body"),
  asyncHandler(rescheduleOrder),
);
