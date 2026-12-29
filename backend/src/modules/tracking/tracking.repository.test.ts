import { beforeEach, expect, it, vi } from "vitest";
import { trackingRepository } from "./tracking.repository";
import { rescheduleOrderSchema } from "../order/order.validation";

const tx = vi.hoisted(() => ({
  order: { updateMany: vi.fn() },
  assignment: { findFirst: vi.fn(), update: vi.fn() },
  trackingEvent: { create: vi.fn() },
  reschedule: { findFirst: vi.fn() },
  agentStatus: { updateMany: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
}));
vi.mock("../../lib/prisma", () => ({
  prisma: { $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) },
}));

const update = trackingRepository.createEventAndUpdateOrder;
const delivery = {
  orderId: "order", expectedStatus: "OUT_FOR_DELIVERY", status: "DELIVERED", agentId: "agent",
} as const;

beforeEach(() => {
  vi.resetAllMocks();
  tx.order.updateMany.mockResolvedValue({ count: 1 });
});

it("requires an accepted assignment belonging to the caller", async () => {
  await expect(update(delivery)).rejects.toMatchObject({ statusCode: 403 });
  expect(tx.assignment.findFirst).toHaveBeenCalledWith({
    where: { orderId: "order", agentId: "agent", status: "ACCEPTED" },
  });
  expect(tx.trackingEvent.create).not.toHaveBeenCalled();
});

it("rejects a stale transition before recording a second event", async () => {
  tx.order.updateMany.mockResolvedValue({ count: 0 });
  await expect(update(delivery)).rejects.toMatchObject({ statusCode: 409 });
  expect(tx.order.updateMany).toHaveBeenCalledWith({
    where: { id: "order", status: "OUT_FOR_DELIVERY" }, data: { status: "DELIVERED" },
  });
  expect(tx.trackingEvent.create).not.toHaveBeenCalled();
});

it("returns reserved capacity on cancellation before acceptance", async () => {
  tx.assignment.findFirst.mockResolvedValue({ id: "offer", agentId: "agent", status: "PENDING" });
  tx.agentStatus.updateMany.mockResolvedValue({ count: 1 });
  tx.agentStatus.findUniqueOrThrow.mockResolvedValue({ activeOrders: 0, capacity: 1, availability: "BUSY" });
  await update({ orderId: "order", expectedStatus: "ASSIGNED", status: "CANCELLED" });
  expect(tx.assignment.findFirst).toHaveBeenCalledWith({
    where: { orderId: "order", status: { in: ["PENDING", "ACCEPTED"] } },
  });
  expect(tx.agentStatus.updateMany).toHaveBeenCalledTimes(1);
  expect(tx.agentStatus.update).toHaveBeenCalledWith({
    where: { userId: "agent" }, data: { availability: "ONLINE" },
  });
});

it("ignores a stale reschedule after a second request", async () => {
  tx.reschedule.findFirst.mockResolvedValue({ id: "new", requestedDate: new Date(0) });
  await expect(update({ orderId: "order", expectedStatus: "RESCHEDULED",
    status: "PENDING", rescheduleId: "old" })).rejects.toMatchObject({ statusCode: 409 });
  expect(tx.trackingEvent.create).not.toHaveBeenCalled();
});

it("rejects past delivery dates", () => {
  expect(rescheduleOrderSchema.safeParse({ requestedDate: new Date(0).toISOString() }).success).toBe(false);
});
