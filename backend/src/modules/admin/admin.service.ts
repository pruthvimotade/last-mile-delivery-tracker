import { prisma } from "../../lib/prisma";
import { ApiError } from "../../utils/ApiError";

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
    return authService.createUser(data);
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
      inTransit,
      failedDeliveries,
      activeAgents,
      totalAgents,
      totalCustomers,
      revenueResult,
    ] = await Promise.all([
      prisma.order.count(),
      prisma.order.count({ where: { createdAt: { gte: startOfToday } } }),
      prisma.order.count({ where: { status: 'DELIVERED' } }),
      prisma.order.count({ where: { status: 'PENDING' } }),
      prisma.order.count({
        where: { status: { in: ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'] } },
      }),
      prisma.order.count({ where: { status: 'FAILED' } }),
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

    return {
      stats: {
        revenue: revenueResult._sum.calculatedPrice ? Number(revenueResult._sum.calculatedPrice) : 0,
        totalOrders,
        todaysOrders,
        deliveredOrders,
        delivered: deliveredOrders,
        pendingOrders,
        inTransit,
        failedDeliveries,
        activeAgents,
        availableAgents: activeAgents,
        totalAgents,
        totalCustomers,
        dateRange,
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

    return prisma.$transaction(async (tx) => {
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
      const updatedOrder = await tx.order.update({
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

      return updatedOrder;
    });
  }
};
