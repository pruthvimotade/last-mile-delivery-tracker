import { prisma } from "../../lib/prisma";
import { logger } from "../../config/logger.config";
import { trackingRepository } from "../tracking/tracking.repository";
import { assignmentService } from "../assignment/assignment.service";

export const cronService = {
  start: () => {
    logger.info("Starting cron service for background tasks");
    
    // Poll every 1 minute
    setInterval(async () => {
      try {
        const now = new Date();
        
        // Filter by date only after selecting the newest request per order.
        const scheduled = await prisma.order.findMany({
          where: { status: "RESCHEDULED" },
          select: { id: true, reschedules: {
            orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1,
            select: { id: true, requestedDate: true },
          } },
        });
        for (const order of scheduled) {
          const latest = order.reschedules[0];
          if (!latest || latest.requestedDate > now) continue;
          try {
            await trackingRepository.createEventAndUpdateOrder({
              orderId: order.id,
              expectedStatus: "RESCHEDULED",
              rescheduleId: latest.id,
              status: "PENDING",
              description: "Scheduled delivery due, returned to assignment queue",
            });
          } catch (err) {
            logger.warn({ err, orderId: order.id }, "Could not claim scheduled delivery");
            continue;
          }

          // 2. Trigger auto-assignment
          void assignmentService.autoAssign(order.id, "SYSTEM").catch(err => {
             logger.error({ err, orderId: order.id }, "Auto-assignment failed during scheduled cron");
          });
        }
      } catch (err) {
        logger.error({ err }, "Error in cron service scheduler");
      }
    }, 60 * 1000);

    // Poll every 20 seconds for expired assignments
    setInterval(async () => {
      try {
        const now = new Date();
        const expiredAssignments = await prisma.assignment.findMany({
          where: {
            status: "PENDING",
            respondByAt: { lte: now }
          }
        });

        for (const assignment of expiredAssignments) {
          logger.info({ assignmentId: assignment.id, orderId: assignment.orderId }, "Assignment response window expired, triggering reassignment");
          
          await assignmentService.reassign(
            assignment.orderId,
            { reason: "Assignment response window expired (+90s timeout)" },
            "SYSTEM",
            "EXPIRED", assignment.id
          ).catch(err => {
            logger.error({ err, orderId: assignment.orderId }, "Reassignment failed for expired assignment in cron");
          });
        }
      } catch (err) {
        logger.error({ err }, "Error in assignment expiration cron check");
      }
    }, 20 * 1000);
  }
};
