import type { Request, Response } from "express";
import { assignmentService } from "./assignment.service";
import type { ManualAssignInput, OrderIdParam } from "./assignment.validation";

/**
 * POST /api/v1/assignments/auto/:orderId
 *
 * Automatically assign the best-scoring agent to the order.
 */
export async function autoAssign(req: Request, res: Response): Promise<void> {
  const { orderId } = req.params as unknown as OrderIdParam;
  const assignedById = req.user!.id;

  const assignment = await assignmentService.autoAssign(orderId, assignedById);

  res.status(201).json({
    success: true,
    message: "Order auto-assigned successfully",
    data: assignment,
  });
}

/**
 * POST /api/v1/assignments/manual/:orderId
 *
 * Admin manually assigns a specific agent to the order.
 */
export async function manualAssign(req: Request, res: Response): Promise<void> {
  const { orderId } = req.params as unknown as OrderIdParam;
  const { agentId } = req.body as ManualAssignInput;
  const assignedById = req.user!.id;

  const assignment = await assignmentService.manualAssign(
    orderId,
    agentId,
    assignedById,
  );

  res.status(201).json({
    success: true,
    message: "Order manually assigned successfully",
    data: assignment,
  });
}
