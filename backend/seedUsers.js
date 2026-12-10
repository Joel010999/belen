const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  console.log("Seeding operators and machines...");
  
  // 1. Ensure basic machines exist
  const machines = [
    { code: 'IMP1', name: 'Impresora 1', type: 'IMPRESION' },
    { code: 'IMP2', name: 'Impresora 2', type: 'IMPRESION' },
    { code: 'LAM1', name: 'Laminadora', type: 'LAMINACION' },
    { code: 'REF1', name: 'Refiladora', type: 'REFILADO' }
  ];

  for (const m of machines) {
    await prisma.machine.upsert({
      where: { code: m.code },
      update: {},
      create: m
    });
  }

  // Fetch machines to get their IDs
  const imp1 = await prisma.machine.findUnique({ where: { code: 'IMP1' }});
  const imp2 = await prisma.machine.findUnique({ where: { code: 'IMP2' }});
  const lam1 = await prisma.machine.findUnique({ where: { code: 'LAM1' }});
  const ref1 = await prisma.machine.findUnique({ where: { code: 'REF1' }});
  let conf1 = await prisma.machine.findFirst({ where: { type: 'CONFECCION' }});
  if (!conf1) {
    conf1 = await prisma.machine.create({
      data: { code: 'CON-01', name: 'Confeccionadora 1', type: 'CONFECCION' }
    });
  }

  // 2. Ensure basic operators exist
  const operators = [
    { legajo: 'OP1', firstName: 'Tomás', lastName: 'Díaz', role: 'IMPRESION', active: false },
    { legajo: 'OP2', firstName: 'Emanuel', lastName: 'Melero', role: 'IMPRESION', active: true },
    { legajo: 'OP3', firstName: 'Franco', lastName: 'Borghi', role: 'IMPRESION', active: true },
    { legajo: 'OP4', firstName: 'Tiago', lastName: 'Ferreyra', role: 'LAMINACION', active: true },
    { legajo: 'OP5', firstName: 'Franco', lastName: 'Castro', role: 'REFILADO', active: true },
    { legajo: 'OP6', firstName: 'Gervasio', lastName: 'Ochoa', role: 'CONFECCION', active: true },
    { legajo: 'OP7', firstName: 'Emanuel', lastName: 'Ferreyra', role: 'IMPRESION', active: true }
  ];

  for (const o of operators) {
    await prisma.operator.upsert({
      where: { legajo: o.legajo },
      update: {},
      create: o
    });
  }

  console.log("Seeding users...");

  // 3. Upsert Users
  const users = [
    {
      username: 'admin',
      passwordHash: 'admin123',
      name: 'Administrador del Sistema',
      role: 'ADMIN'
    },
    {
      username: 'vendedor',
      passwordHash: 'ventas123',
      name: 'Vendedor / Comercial',
      role: 'VENDEDOR'
    },
    {
      username: 'impresora1',
      passwordHash: 'planta123',
      name: 'Terminal Impresora 1',
      role: 'MACHINE',
      machineId: imp1.id
    },
    {
      username: 'impresora2',
      passwordHash: 'planta123',
      name: 'Terminal Impresora 2',
      role: 'MACHINE',
      machineId: imp2.id
    },
    {
      username: 'laminadora',
      passwordHash: 'planta123',
      name: 'Terminal Laminadora',
      role: 'MACHINE',
      machineId: lam1.id
    },
    {
      username: 'refiladora',
      passwordHash: 'planta123',
      name: 'Terminal Refiladora',
      role: 'MACHINE',
      machineId: ref1.id
    },
    {
      username: 'confeccion',
      passwordHash: 'planta123',
      name: 'Terminal Confeccion',
      role: 'MACHINE',
      machineId: conf1.id
    }
  ];

  for (const u of users) {
    await prisma.user.upsert({
      where: { username: u.username },
      update: {
        passwordHash: u.passwordHash,
        role: u.role,
        machineId: u.machineId || null
      },
      create: u
    });
  }

  console.log("Seeding complete!");
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
