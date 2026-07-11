import { PrismaClient, UserRole, OrderType, PaymentType, RateType, OrderStatus, AssignmentStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting database seed...');

  // Clean up existing data
  await prisma.notification.deleteMany();
  await prisma.trackingEvent.deleteMany();
  await prisma.statusOverrideLog.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.reschedule.deleteMany();
  await prisma.order.deleteMany();
  await prisma.rateCard.deleteMany();
  await prisma.area.deleteMany();
  await prisma.zone.deleteMany();
  await prisma.agentStatus.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash('Password@123', 10);

  // 1. Create Admin
  const admin = await prisma.user.create({
    data: {
      email: 'admin@logistics.in',
      phone: '+919999999999',
      password: passwordHash,
      name: 'System Admin',
      role: UserRole.ADMIN,
      isVerified: true,
    },
  });
  console.log('✅ Created 1 Admin');

  // 2. Create Delivery Agents
  const agentRatings = [4.80, 4.20, 4.90, 3.80, 4.50];
  const agentAcceptanceRates = [95.00, 80.00, 98.00, 70.00, 90.00];
  const agentVehicles = ['BIKE', 'VAN', 'TRUCK', 'BIKE', 'VAN'];

  const agents = [];
  for (let i = 0; i < 5; i++) {
    const agent = await prisma.user.create({
      data: {
        email: `agent${i + 1}@logistics.in`,
        phone: `+91888888888${i}`,
        password: passwordHash,
        name: `Agent ${i + 1}`,
        role: UserRole.AGENT,
        isVerified: true,
        agentStatus: {
          create: {
            availability: 'ONLINE',
            capacity: 10,
            latitude: 19.0760 + (i * 0.01), // Around Mumbai
            longitude: 72.8777 + (i * 0.01),
            rating: agentRatings[i],
            acceptanceRate: agentAcceptanceRates[i],
            vehicleType: agentVehicles[i],
          },
        },
      },
    });
    agents.push(agent);
  }
  console.log('✅ Created 5 Delivery Agents');

  // 3. Create Customers
  const customers = [];
  for (let i = 0; i < 5; i++) {
    const customer = await prisma.user.create({
      data: {
        email: `customer${i + 1}@logistics.in`,
        phone: `+91777777777${i}`,
        password: passwordHash,
        name: `Customer ${i + 1}`,
        role: UserRole.CUSTOMER,
        isVerified: true,
      },
    });
    customers.push(customer);
  }
  console.log('✅ Created 5 Customers');

  // 4. Create Zones
  const zonesData = [
    { name: 'Mumbai North', code: 'Z-MUM-N' },
    { name: 'Mumbai South', code: 'Z-MUM-S' },
    { name: 'Pune City', code: 'Z-PUN-C' },
  ];
  const zones = [];
  for (const z of zonesData) {
    const zone = await prisma.zone.create({ data: z });
    zones.push(zone);
  }
  console.log('✅ Created Zones');

  // 5. Create Areas
  // Indian pincodes: 6 digits
  const areasData = [
    { name: 'Andheri', code: 'A-AND', pincode: '400053', zoneId: zones[0].id, latitude: 19.1136, longitude: 72.8697 },
    { name: 'Borivali', code: 'A-BOR', pincode: '400092', zoneId: zones[0].id, latitude: 19.2307, longitude: 72.8567 },
    { name: 'Colaba', code: 'A-COL', pincode: '400005', zoneId: zones[1].id, latitude: 18.9067, longitude: 72.8147 },
    { name: 'Dadar', code: 'A-DAD', pincode: '400014', zoneId: zones[1].id, latitude: 19.0178, longitude: 72.8478 },
    { name: 'Shivajinagar', code: 'A-SHV', pincode: '411005', zoneId: zones[2].id, latitude: 18.5314, longitude: 73.8446 },
    { name: 'Kothrud', code: 'A-KOT', pincode: '411038', zoneId: zones[2].id, latitude: 18.5074, longitude: 73.8077 },
  ];
  const areas = [];
  for (const a of areasData) {
    const area = await prisma.area.create({ data: a });
    areas.push(area);
  }
  console.log('✅ Created Areas');

  // 6. Create Rate Cards
  // INTRA_ZONE | B2C       | ₹35.00     | ₹10.00        | ₹25.00
  // INTER_ZONE | B2C       | ₹60.00     | ₹15.00        | ₹30.00
  // INTRA_ZONE | B2B       | ₹40.00     | ₹8.00         | ₹20.00
  // INTER_ZONE | B2B       | ₹70.00     | ₹12.00        | ₹25.00
  const rateCardsData = [
    { name: 'Intra-Zone B2C Base', rateType: RateType.INTRA_ZONE, orderType: OrderType.B2C, basePrice: 35.00, perUnitPrice: 10.00, codSurcharge: 25.00, isActive: true },
    { name: 'Inter-Zone B2C Base', rateType: RateType.INTER_ZONE, orderType: OrderType.B2C, basePrice: 60.00, perUnitPrice: 15.00, codSurcharge: 30.00, isActive: true },
    { name: 'Intra-Zone B2B Base', rateType: RateType.INTRA_ZONE, orderType: OrderType.B2B, basePrice: 40.00, perUnitPrice: 8.00, codSurcharge: 20.00, isActive: true },
    { name: 'Inter-Zone B2B Base', rateType: RateType.INTER_ZONE, orderType: OrderType.B2B, basePrice: 70.00, perUnitPrice: 12.00, codSurcharge: 25.00, isActive: true },
  ];
  for (const rc of rateCardsData) {
    await prisma.rateCard.create({ data: rc });
  }
  console.log('✅ Created Rate Cards');

  // 7. Create Orders
  const order = await prisma.order.create({
    data: {
      orderNumber: `ORD20261011001`,
      customerId: customers[0].id,
      pickupAreaId: areas[0].id,
      dropAreaId: areas[1].id,
      pickupAddress: '123 Andheri East',
      pickupContact: '+919999999999',
      dropAddress: '456 Borivali West',
      dropContact: '+918888888888',
      actualWeight: 4,
      billableWeight: 4.8,
      orderType: OrderType.B2C,
      paymentType: PaymentType.COD,
      calculatedPrice: 108.00,
      status: OrderStatus.PENDING,
      description: 'Test Order 1',
    },
  });

  await prisma.trackingEvent.create({
    data: {
      orderId: order.id,
      status: OrderStatus.PENDING,
      description: 'Order placed successfully',
    }
  });

  console.log('✅ Created Test Order');
  console.log('🎉 Seed script finished successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
