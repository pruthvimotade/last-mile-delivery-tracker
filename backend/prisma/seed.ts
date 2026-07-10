import { PrismaClient, UserRole, OrderType, PaymentType, RateType, OrderStatus, AssignmentStatus } from '@prisma/client';
import { fakerEN_IN as faker } from '@faker-js/faker';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting database seed...');

  // Clean up existing data (Optional, based on requirement, but good practice for seed)
  await prisma.notification.deleteMany();
  await prisma.trackingEvent.deleteMany();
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
      phone: faker.phone.number('+91##########'),
      password: passwordHash,
      name: 'System Admin',
      role: UserRole.ADMIN,
    },
  });
  console.log('✅ Created 1 Admin');

  // 2. Create 10 Delivery Agents
  const agents = [];
  for (let i = 0; i < 10; i++) {
    const agent = await prisma.user.create({
      data: {
        email: `agent${i + 1}@logistics.in`,
        phone: faker.phone.number('+91##########'),
        password: passwordHash,
        name: faker.person.fullName(),
        role: UserRole.AGENT,
        agentStatus: {
          create: {
            availability: 'ONLINE',
            capacity: faker.number.int({ min: 5, max: 20 }),
            latitude: faker.location.latitude({ min: 18.8, max: 19.3 }), // Roughly Mumbai coords
            longitude: faker.location.longitude({ min: 72.7, max: 73.1 }),
          },
        },
      },
    });
    agents.push(agent);
  }
  console.log('✅ Created 10 Delivery Agents');

  // 3. Create 30 Customers
  const customers = [];
  for (let i = 0; i < 30; i++) {
    const customer = await prisma.user.create({
      data: {
        email: faker.internet.email(),
        phone: faker.phone.number('+91##########'),
        password: passwordHash,
        name: faker.person.fullName(),
        role: UserRole.CUSTOMER,
      },
    });
    customers.push(customer);
  }
  console.log('✅ Created 30 Customers');

  // 4. Create 6 Zones
  const zones = [];
  const zoneNames = ['Mumbai North', 'Mumbai South', 'Navi Mumbai', 'Thane', 'Pune City', 'Pune PCMC'];
  for (let i = 0; i < 6; i++) {
    const zone = await prisma.zone.create({
      data: {
        name: zoneNames[i],
        code: `ZN${i + 1}`,
      },
    });
    zones.push(zone);
  }
  console.log('✅ Created 6 Zones');

  // 5. Create 24 Areas (4 per Zone)
  const areas = [];
  let areaCounter = 1;
  for (const zone of zones) {
    for (let i = 0; i < 4; i++) {
      const area = await prisma.area.create({
        data: {
          name: `${faker.location.city()} Area ${i + 1}`,
          code: `AR${areaCounter++}`,
          pincode: faker.location.zipCode('######'),
          zoneId: zone.id,
        },
      });
      areas.push(area);
    }
  }
  console.log('✅ Created 24 Areas');

  // 6. Create 25 Rate Cards
  const rateCards = [];
  const rateTypes = [RateType.BASE, RateType.PER_KG, RateType.PER_KM, RateType.FLAT];
  const orderTypes = [OrderType.STANDARD, OrderType.EXPRESS, OrderType.SAME_DAY, OrderType.SCHEDULED];
  
  for (let i = 0; i < 25; i++) {
    const rateType = faker.helpers.arrayElement(rateTypes);
    const orderType = faker.helpers.arrayElement(orderTypes);
    
    const rateCard = await prisma.rateCard.create({
      data: {
        name: `${orderType} - ${rateType} Rate`,
        rateType: rateType,
        orderType: orderType,
        basePrice: faker.number.int({ min: 50, max: 200 }),
        perUnitPrice: faker.number.int({ min: 10, max: 50 }),
        minWeight: 0,
        maxWeight: faker.number.int({ min: 10, max: 100 }),
        codSurcharge: faker.number.int({ min: 20, max: 100 }),
        isActive: true,
      },
    });
    rateCards.push(rateCard);
  }
  console.log('✅ Created 25 Rate Cards');

  // 7. Create 50 Orders with Assignments, Tracking, and Notifications
  for (let i = 0; i < 50; i++) {
    const customer = faker.helpers.arrayElement(customers);
    const pickupArea = faker.helpers.arrayElement(areas);
    const dropArea = faker.helpers.arrayElement(areas);
    const agent = faker.helpers.arrayElement(agents);
    const status = faker.helpers.arrayElement([
      OrderStatus.PENDING,
      OrderStatus.ASSIGNED,
      OrderStatus.PICKED_UP,
      OrderStatus.IN_TRANSIT,
      OrderStatus.OUT_FOR_DELIVERY,
      OrderStatus.DELIVERED,
      OrderStatus.FAILED
    ]);

    const order = await prisma.order.create({
      data: {
        orderNumber: `ORD${faker.string.alphanumeric(8).toUpperCase()}`,
        customerId: customer.id,
        pickupAreaId: pickupArea.id,
        dropAreaId: dropArea.id,
        pickupAddress: faker.location.streetAddress(),
        pickupContact: faker.phone.number('+91##########'),
        dropAddress: faker.location.streetAddress(),
        dropContact: faker.phone.number('+91##########'),
        actualWeight: faker.number.float({ min: 1, max: 25, fractionDigits: 2 }),
        billableWeight: faker.number.float({ min: 1, max: 25, fractionDigits: 2 }),
        orderType: faker.helpers.arrayElement(orderTypes),
        paymentType: faker.helpers.arrayElement([PaymentType.PREPAID, PaymentType.COD]),
        calculatedPrice: faker.number.int({ min: 100, max: 1500 }),
        status: status,
        description: faker.commerce.productDescription(),
      },
    });

    // Create Initial Tracking Event (Order Created)
    await prisma.trackingEvent.create({
      data: {
        orderId: order.id,
        status: OrderStatus.PENDING,
        description: 'Order placed successfully',
      }
    });

    // If order has progressed past PENDING, create Assignment
    if (status !== OrderStatus.PENDING) {
      const assignmentStatus = status === OrderStatus.DELIVERED ? AssignmentStatus.COMPLETED 
        : status === OrderStatus.FAILED ? AssignmentStatus.CANCELLED 
        : AssignmentStatus.ACCEPTED;

      await prisma.assignment.create({
        data: {
          orderId: order.id,
          agentId: agent.id,
          assignedById: admin.id,
          status: assignmentStatus,
          assignmentScore: faker.number.float({ min: 70, max: 99, fractionDigits: 2 }),
          assignmentReason: 'System Auto Assignment',
        }
      });

      // Add Assigned Tracking Event
      await prisma.trackingEvent.create({
        data: {
          orderId: order.id,
          status: OrderStatus.ASSIGNED,
          description: `Assigned to Agent: ${agent.name}`,
        }
      });
    }

    // Add Final Tracking Event based on current status
    if (status !== OrderStatus.PENDING && status !== OrderStatus.ASSIGNED) {
      await prisma.trackingEvent.create({
        data: {
          orderId: order.id,
          status: status,
          description: `Order is currently ${status.replace('_', ' ')}`,
        }
      });
    }

    // Create Notification
    await prisma.notification.create({
      data: {
        userId: customer.id,
        channel: 'EMAIL',
        status: 'SENT',
        title: `Order Update: ${order.orderNumber}`,
        body: `Your order is currently ${status.replace('_', ' ')}.`,
      }
    });
  }
  console.log('✅ Created 50 Orders with Assignments, Tracking Events & Notifications');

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
