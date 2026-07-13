import { prisma } from "../../lib/prisma";
import { ApiError } from "../../utils/ApiError";
import { notificationService } from "../notification/notification.service";

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLng = (lng2 - lng1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) *
      Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export const adminService = {
  // Zones
  async getZones() {
    return prisma.zone.findMany({ orderBy: { name: 'asc' } });
  },
  async createZone(data: any) {
    return prisma.zone.create({ data });
  },
  async updateZone(id: string, data: any) {
    return prisma.zone.update({ where: { id }, data });
  },

  // Areas
  async getAreas(zoneId?: string) {
    return prisma.area.findMany({
      where: zoneId ? { zoneId } : undefined,
      include: { zone: true },
      orderBy: { name: 'asc' },
    });
  },
  async createArea(data: any) {
    return prisma.area.create({ data });
  },
  async updateArea(id: string, data: any) {
    return prisma.area.update({ where: { id }, data });
  },

  // Rate Cards
  async getRateCards() {
    return prisma.rateCard.findMany({ orderBy: { createdAt: 'desc' } });
  },
  async createRateCard(data: any) {
    return prisma.rateCard.create({ data });
  },
  async updateRateCard(id: string, data: any) {
    return prisma.rateCard.update({ where: { id }, data });
  },

  // Agents
  async getAgents() {
    return prisma.user.findMany({
      where: { role: 'AGENT' },
      include: { 
        agentStatus: true,
        _count: {
          select: { agentAssignments: true }
        }
      },
    });
  },
  async updateAgentStatus(id: string, status: any) {
    return prisma.user.update({
      where: { id },
      data: { status },
    });
  },

  // Users (Staff & Customers)
  async getUsers(params: { page: number; limit: number; role?: any; status?: any }) {
    const where: any = {};
    if (params.role) where.role = params.role;
    if (params.status) where.status = params.status;

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          role: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.user.count({ where }),
    ]);

    return {
      users,
      total,
      page: params.page,
      limit: params.limit,
      totalPages: Math.ceil(total / params.limit),
    };
  },
  
  async createStaff(data: any) {
    // We import authService dynamically to avoid circular dependencies if any, 
    // or just import it at the top. Let's assume we import it.
    const { authService } = await import("../auth/auth.service");
    return authService.createUser({
      ...data,
      isVerified: true,
      isPhoneVerified: true
    });
  },

  // Analytics
  async getAnalytics(dateRange: string) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      totalOrders,
      todaysOrders,
      deliveredOrders,
      pendingOrders,
      assignedOrders,
      outForDelivery,
      failedDeliveries,
      activeAgents,
      availableAgents,
      totalAgents,
      totalCustomers,
      revenueResult,
    ] = await Promise.all([
      prisma.order.count(),
      prisma.order.count({ where: { createdAt: { gte: startOfToday } } }),
      prisma.order.count({ where: { status: 'DELIVERED' } }),
      prisma.order.count({ where: { status: 'PENDING' } }),
      prisma.order.count({ where: { status: 'ASSIGNED' } }),
      prisma.order.count({ where: { status: 'OUT_FOR_DELIVERY' } }),
      prisma.order.count({ where: { status: 'FAILED' } }),
      prisma.agentStatus.count({ where: { availability: { not: 'OFFLINE' } } }),
      prisma.agentStatus.count({ where: { availability: 'ONLINE' } }),
      prisma.user.count({ where: { role: 'AGENT' } }),
      prisma.user.count({ where: { role: 'CUSTOMER' } }),
      prisma.order.aggregate({
        _sum: { calculatedPrice: true },
        where: { status: { notIn: ['FAILED', 'CANCELLED'] } },
      }),
    ]);

    const recentOrders = await prisma.order.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: {
        customer: true,
        assignments: {
          include: { agent: true }
        },
        trackingEvents: true
      }
    });

    const recentAssignments = await prisma.assignment.findMany({
      take: 5,
      orderBy: { assignedAt: 'desc' },
      include: { order: true, agent: true }
    });

    const recentTracking = await prisma.trackingEvent.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: { order: true }
    });

    // Zone Saturation calculation
    const zones = await prisma.zone.findMany();
    const zoneSaturations: Array<{ zoneId: string; zoneName: string; ratio: number; isSaturated: boolean }> = [];

    const areas = await prisma.area.findMany({
      select: { id: true, zoneId: true, latitude: true, longitude: true }
    });
    const onlineAgents = await prisma.agentStatus.findMany({
      where: { availability: "ONLINE" }
    });

    for (const z of zones) {
      const agents = onlineAgents.filter(agent => {
        if (agent.latitude === null || agent.longitude === null) return false;
        let minDistance = Infinity;
        let closestAreaZoneId = null;

        for (const area of areas) {
          if (area.latitude === null || area.longitude === null) continue;
          const dist = haversineKm(
            Number(agent.latitude),
            Number(agent.longitude),
            Number(area.latitude),
            Number(area.longitude)
          );
          if (dist < minDistance) {
            minDistance = dist;
            closestAreaZoneId = area.zoneId;
          }
        }
        return closestAreaZoneId === z.id;
      });

      if (agents.length > 0) {
        const overloadedCount = agents.filter(a => a.activeOrders >= a.capacity).length;
        const ratio = overloadedCount / agents.length;
        if (ratio > 0.8) {
          zoneSaturations.push({
            zoneId: z.id,
            zoneName: z.name,
            ratio,
            isSaturated: true
          });
        }
      }
    }

    return {
      stats: {
        revenue: revenueResult._sum.calculatedPrice ? Number(revenueResult._sum.calculatedPrice) : 0,
        totalOrders,
        todaysOrders,
        deliveredOrders,
        delivered: deliveredOrders,
        pendingOrders,
        assignedOrders,
        outForDelivery,
        failedDeliveries,
        activeAgents,
        availableAgents,
        totalAgents,
        totalCustomers,
        dateRange,
        zoneSaturations,
      },
      recentOrders,
      recentAssignments,
      recentTracking,
    };
  },

  // Order Override
  async overrideTracking(orderId: string, toStatus: any, reason: string, adminId: string) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw ApiError.notFound("Order not found");

    const updatedOrder = await prisma.$transaction(async (tx) => {
      // Create override log
      await tx.statusOverrideLog.create({
        data: {
          orderId,
          fromStatus: order.status,
          toStatus,
          reason,
          overriddenById: adminId,
        }
      });

      // Update Order
      const updated = await tx.order.update({
        where: { id: orderId },
        data: { status: toStatus },
      });

      // Create tracking event
      await tx.trackingEvent.create({
        data: {
          orderId,
          status: toStatus,
          description: `Status overridden by Admin: ${reason}`,
        }
      });

      // Fix agent capacity leak on terminal states during admin override
      const terminalStates = ["DELIVERED", "FAILED", "CANCELLED", "RETURNED"];
      if (terminalStates.includes(toStatus)) {
        const assignment = await tx.assignment.findFirst({
          where: { orderId, status: { in: ["ACCEPTED", "PENDING"] } },
        });

        if (assignment) {
          const newAssignmentStatus = toStatus === "DELIVERED" ? "COMPLETED" : "CANCELLED";
          await tx.assignment.update({
            where: { id: assignment.id },
            data: { status: newAssignmentStatus, completedAt: new Date() }
          });

          const agentStatus = await tx.agentStatus.findUnique({
            where: { userId: assignment.agentId }
          });

          if (agentStatus && agentStatus.activeOrders > 0) {
            const updatedActiveOrders = agentStatus.activeOrders - 1;
            const newAvailability = (agentStatus.availability === "BUSY" && updatedActiveOrders < agentStatus.capacity) 
              ? "ONLINE" 
              : agentStatus.availability;

            await tx.agentStatus.update({
              where: { userId: assignment.agentId },
              data: {
                activeOrders: updatedActiveOrders,
                availability: newAvailability
              }
            });
          }
        }
      }

      return updated;
    });

    void notificationService.sendStatusUpdate(orderId);

    return updatedOrder;
  }
};
