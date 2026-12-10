import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // Clear existing to avoid duplicates or simply use upsert
  
  // Upsert Operators
  const ops = [
    { firstName: 'Tomás', lastName: 'Díaz', code: 'OP001', active: false },
    { firstName: 'Emanuel', lastName: 'Melero', code: 'OP002', active: true },
    { firstName: 'Franco', lastName: 'Borghi', code: 'OP003', active: true },
    { firstName: 'Tiago', lastName: 'Ferreyra', code: 'OP004', active: true },
    { firstName: 'Franco', lastName: 'Castro', code: 'OP005', active: true },
    { firstName: 'Gervasio', lastName: 'Ochoa', code: 'OP006', active: true },
    { firstName: 'Emanuel', lastName: 'Ferreyra', code: 'OP007', active: true }
  ];

  for (const op of ops) {
    const existing = await prisma.operator.findFirst({ where: { firstName: op.firstName, lastName: op.lastName }});
    if (!existing) {
      await prisma.operator.create({ data: { firstName: op.firstName, lastName: op.lastName, active: op.active, legajo: op.code, role: 'OPERATOR' } });
    }
  }

  // Upsert Machines
  const machines = [
    { name: 'Impresora 1', type: 'IMPRESION', code: 'IMP1' },
    { name: 'Impresora 2', type: 'IMPRESION', code: 'IMP2' },
    { name: 'Laminadora', type: 'LAMINACION', code: 'LAM1' },
    { name: 'Refiladora', type: 'REFILADO', code: 'REF1' },
    { name: 'Confeccionadora 1', type: 'CONFECCION', code: 'CONF1' },
    { name: 'Rapar', type: 'RAPAR', code: 'RAP1' }
  ];

  for (const m of machines) {
    const existing = await prisma.machine.findFirst({ where: { name: m.name } });
    if (!existing) {
      await prisma.machine.create({ data: m });
    }
  }

  console.log('Database updated with requested operators and machines.');
}

main()
  .catch(e => {
    console.error(e);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
