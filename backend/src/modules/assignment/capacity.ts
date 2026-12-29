import type { Prisma } from "@prisma/client";

// All callers hold the order lock. Serialize concurrent returns for the same agent.
export async function releaseCapacity(tx: Prisma.TransactionClient, userId: string) {
  const changed = await tx.agentStatus.updateMany({
    where: { userId, activeOrders: { gt: 0 } },
    data: { activeOrders: { decrement: 1 } },
  });
  if (!changed.count) return;
  const agent = await tx.agentStatus.findUniqueOrThrow({ where: { userId } });
  if (agent.availability === "BUSY" && agent.activeOrders < agent.capacity) {
    await tx.agentStatus.update({ where: { userId }, data: { availability: "ONLINE" } });
  }
}
