import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const API_BASE = process.env.QA_API_BASE || 'http://127.0.0.1:3001/api';
const QA_DB_URL = process.env.DATABASE_URL;

if (!QA_DB_URL || !QA_DB_URL.includes('schema=silcar_qa_audit')) {
  throw new Error('SEGURIDAD QA: esta suite solo puede ejecutarse contra schema=silcar_qa_audit.');
}

const prisma = new PrismaClient({ datasources: { db: { url: QA_DB_URL } } });

async function apiReq(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, ok: res.ok, data: json, raw: text };
}

let adminAuth;
let machines;
let clients;
let products;
let operators;

test.before(async () => {
  const loginRes = await apiReq('/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin123' },
  });
  assert.equal(loginRes.status, 200, `Admin login failed: ${JSON.stringify(loginRes.data)}`);
  adminAuth = loginRes.data;

  const [mRes, cRes, pRes, oRes] = await Promise.all([
    apiReq('/machines', { token: adminAuth.token }),
    apiReq('/clients', { token: adminAuth.token }),
    apiReq('/products', { token: adminAuth.token }),
    apiReq('/operators', { token: adminAuth.token }),
  ]);
  machines = mRes.data;
  clients = cRes.data;
  products = pRes.data;
  operators = oRes.data;
});

test.after(async () => {
  await prisma.$disconnect();
});

test('1. Operadores: Tomás Díaz inactivo preservando histórico, Emanuel Ferreyra nuevo y Gervasio Ochoa corregido', async () => {
  const tomas = operators.find(
    (o) => o.firstName.toLowerCase().includes('tom') && o.lastName.toLowerCase().includes('d')
  );
  const emanuel = operators.find(
    (o) => o.firstName.toLowerCase() === 'emanuel' && o.lastName.toLowerCase() === 'ferreyra'
  );
  const gervasio = operators.find((o) => o.firstName.toLowerCase() === 'gervasio');

  assert.ok(tomas, 'Tomás Díaz debe seguir existiendo en DB para preservar histórico');
  assert.equal(tomas.active, false, 'Tomás Díaz debe figurar inactivo (fuera de nuevas órdenes)');
  assert.ok(emanuel, 'Emanuel Ferreyra debe existir como operario activo');
  assert.equal(emanuel.active, true, 'Emanuel Ferreyra debe estar activo');
  assert.notEqual(emanuel.id, tomas.id, 'Emanuel Ferreyra debe tener un registro propio, distinto al id histórico de Tomás Díaz');
  assert.ok(gervasio, 'Gervasio debe existir');
  assert.equal(gervasio.lastName, 'Ochoa', 'El apellido de Gervasio debe ser Ochoa');
  assert.equal(gervasio.active, true);

  // Confirm Tomás historical FK references are intact in DB
  const tomasProcCount = await prisma.productionProcess.count({ where: { operatorId: tomas.id } });
  const tomasChecklistCount = await prisma.processChecklist.count({ where: { operatorId: tomas.id } });
  assert.ok(tomasProcCount >= 1 || tomasChecklistCount >= 1, 'Los registros históricos de Tomás Díaz deben permanecer intactos');
});

test('2-6. TACA simultánea, Independencia Impresión/Refiladora, Trabajo terminado en Refiladora, Polipropileno y CSV', async () => {
  const mImp = machines.find((m) => String(m.type).toUpperCase() === 'IMPRESION');
  const mRef = machines.find((m) => String(m.type).toUpperCase() === 'REFILADO');
  const activeOp = operators.find((o) => o.active && o.firstName === 'Emanuel' && o.lastName === 'Ferreyra');
  assert.ok(mImp && mRef && activeOp);

  const uniqueNum = `QA-ITER2-${Date.now()}`;
  const createRes = await apiReq('/orders', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderNumber: uniqueNum,
      clientId: clients[0].id,
      deliveryDate: '2026-12-28',
      workType: 'LAMINA',
      unit: 'Metros',
      machineIds: [mImp.id, mRef.id],
      operatorIds: [activeOp.id],
      operatorsText: 'Emanuel Ferreyra',
      products: [
        { productId: products[0].id, plannedQty: '2500', materialType: 'Polipropileno' }
      ],
      technicalSpec: {
        materialMeasure: '420/30',
        cut: '30',
        lamina: 'Polipropileno',
        meters: '2500',
        tube: 'Lámina',
        printingType: 'Directa',
        printingExitSense: 'Salida propia Impresión',
        printingCoilDiameter: '450',
        printingRefiladoFinished: 'De pie',
        pie: 'X',
        cabeza: '',
        tacaRight: 'X',
        tacaLeft: 'X',
        // Refiladora deliberately different from Impresión to prove 100% independence
        refiladoExitSense: 'Salida independiente Refiladora',
        refiladoDePie: false,
        refiladoDeCabeza: true,
        refiladoTacaRight: '',
        refiladoTacaLeft: 'Izquierda',
        refiladoAnchoEspira: '380',
        refiladoCoilDiameter: '520',
        refiladoMeters: '2450',
      },
    },
  });
  assert.equal(createRes.status, 201, `Create order failed: ${JSON.stringify(createRes.data)}`);
  const orderId = createRes.data.id;

  const getRes = await apiReq(`/orders/${orderId}`, { token: adminAuth.token });
  assert.equal(getRes.status, 200);
  const spec = getRes.data.technicalSpec;

  // Polipropileno saved cleanly
  assert.equal(getRes.data.products[0].materialType, 'Polipropileno');
  assert.equal(spec.lamina, 'Polipropileno');

  // TACA both simultaneously in Impresión
  assert.equal(spec.tacaRight, 'X');
  assert.equal(spec.tacaLeft, 'X');

  // Trabajo terminado en Refiladora saved independently in Impresión
  assert.equal(spec.printingRefiladoFinished, 'De pie');

  // Impresión vs Refiladora 100% independent
  assert.equal(spec.printingExitSense, 'Salida propia Impresión');
  assert.equal(spec.pie, 'X');
  assert.equal(spec.cabeza, null);
  assert.equal(spec.refiladoExitSense, 'Salida independiente Refiladora');
  assert.equal(spec.refiladoDePie, false);
  assert.equal(spec.refiladoDeCabeza, true);
  assert.equal(spec.refiladoTacaRight, null);
  assert.equal(spec.refiladoTacaLeft, 'Izquierda');

  // Update ONLY Impresión fields and verify Refiladora stays untouched + set BOTH Refiladora Taca
  const updateRes = await apiReq(`/orders/${orderId}`, {
    method: 'PUT',
    token: adminAuth.token,
    body: {
      orderNumber: uniqueNum,
      clientId: clients[0].id,
      deliveryDate: '2026-12-28',
      workType: 'LAMINA',
      unit: 'Metros',
      machineIds: [mImp.id, mRef.id],
      operatorIds: [activeOp.id],
      operatorsText: 'Emanuel Ferreyra',
      products: [
        { productId: products[0].id, plannedQty: '2500', materialType: 'Polipropileno' }
      ],
      technicalSpec: {
        ...spec,
        printingExitSense: 'Salida Impresión Actualizada',
        printingRefiladoFinished: 'De cabeza',
        pie: '',
        cabeza: 'X',
        tacaRight: '',
        tacaLeft: 'X',
        // Keep Refiladora independent & test both Taca in Refiladora too
        refiladoExitSense: 'Salida independiente Refiladora',
        refiladoDePie: true,
        refiladoDeCabeza: false,
        refiladoTacaRight: 'Derecha',
        refiladoTacaLeft: 'Izquierda',
      },
    },
  });
  assert.equal(updateRes.status, 200, `Update order failed: ${JSON.stringify(updateRes.data)}`);

  const afterUpdate = await apiReq(`/orders/${orderId}`, { token: adminAuth.token });
  const spec2 = afterUpdate.data.technicalSpec;
  assert.equal(spec2.printingExitSense, 'Salida Impresión Actualizada');
  assert.equal(spec2.printingRefiladoFinished, 'De cabeza');
  assert.equal(spec2.tacaRight, null);
  assert.equal(spec2.tacaLeft, 'X');
  assert.equal(spec2.refiladoExitSense, 'Salida independiente Refiladora');
  assert.equal(spec2.refiladoDePie, true);
  assert.equal(spec2.refiladoDeCabeza, false);
  assert.equal(spec2.refiladoTacaRight, 'Derecha');
  assert.equal(spec2.refiladoTacaLeft, 'Izquierda');

  // Invalid printingRefiladoFinished must return 400
  const invalidRes = await apiReq(`/orders/${orderId}`, {
    method: 'PUT',
    token: adminAuth.token,
    body: {
      orderNumber: uniqueNum,
      clientId: clients[0].id,
      deliveryDate: '2026-12-28',
      workType: 'LAMINA',
      unit: 'Metros',
      machineIds: [mImp.id, mRef.id],
      operatorsText: 'Emanuel Ferreyra',
      products: [{ productId: products[0].id, plannedQty: '2500', materialType: 'Polipropileno' }],
      technicalSpec: { ...spec2, printingRefiladoFinished: 'De costado' },
    },
  });
  assert.equal(invalidRes.status, 400, 'Valor inválido en Trabajo terminado en Refiladora debe devolver 400');

  // Operational Refilado process with BOTH Taca selected
  await apiReq(`/orders/${orderId}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'REFILADO', action: 'START', machineId: mRef.id, operatorId: activeOp.id },
  });
  const procRes = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId,
      type: 'REFILADO',
      machineId: mRef.id,
      operatorId: activeOp.id,
      refiladoData: {
        exitSense: 'Bobinado externo',
        tacaRight: 'Derecha',
        tacaLeft: 'Izquierda',
        producedKg: 195.5,
      },
    },
  });
  assert.ok(procRes.status === 200 || procRes.status === 201, `Save refilado failed: ${JSON.stringify(procRes.data)}`);

  const afterProc = await apiReq(`/orders/${orderId}`, { token: adminAuth.token });
  const refProc = afterProc.data.processes.find((p) => p.type === 'REFILADO' && p.status !== 'Planificada');
  assert.equal(refProc.refiladoData.tacaRight, 'Derecha');
  assert.equal(refProc.refiladoData.tacaLeft, 'Izquierda');
  assert.equal(refProc.refiladoData.tacaDerIzq, 'Derecha e Izquierda');

  // Verify CSV export includes new column and Polipropileno
  const csvRes = await apiReq('/orders/export-csv', { token: adminAuth.token });
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.raw.includes('Impresion - Trabajo Terminado en Refiladora'), 'CSV debe incluir columna Trabajo Terminado en Refiladora');
  assert.ok(csvRes.raw.includes(uniqueNum), 'CSV debe incluir la orden nueva');
  assert.ok(csvRes.raw.includes('De cabeza'), 'CSV debe incluir valor De cabeza');
});

test('7. Creación con solo Impresión NO deriva ni contamina campos de Refiladora', async () => {
  const mImp = machines.find((m) => String(m.type).toUpperCase() === 'IMPRESION');
  const uniqueNum = `QA-INDEP-${Date.now()}`;
  const res = await apiReq('/orders', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderNumber: uniqueNum,
      clientId: clients[0].id,
      deliveryDate: '2026-12-29',
      workType: 'LAMINA',
      unit: 'Metros',
      machineIds: [mImp.id],
      operatorsText: 'Emanuel Ferreyra',
      products: [{ productId: products[0].id, plannedQty: '1000', materialType: 'Polipropileno' }],
      technicalSpec: {
        lamina: 'Polipropileno',
        pie: 'X',
        tacaRight: 'X',
        printingExitSense: 'Solo Impresión',
        printingRefiladoFinished: 'De pie',
      },
    },
  });
  assert.equal(res.status, 201);
  const detail = await apiReq(`/orders/${res.data.id}`, { token: adminAuth.token });
  const spec = detail.data.technicalSpec;
  assert.equal(spec.printingExitSense, 'Solo Impresión');
  assert.equal(spec.tacaRight, 'X');
  assert.equal(spec.printingRefiladoFinished, 'De pie');
  assert.equal(spec.refiladoExitSense, null, 'Refiladora exitSense no debe derivarse desde Impresión');
  assert.equal(spec.refiladoTacaRight, null, 'Refiladora tacaRight no debe derivarse desde Impresión');
  assert.equal(spec.refiladoTacaLeft, null, 'Refiladora tacaLeft no debe derivarse desde Impresión');
  assert.equal(spec.refiladoDePie, null, 'Refiladora dePie no debe derivarse desde Impresión');
});

test('8. Separación Producto Elaborado (Discos/Mangas/Otro) vs Material (BOPP/COEX/Polipropileno) + compatibilidad histórica y CSV', async () => {
  const mImp = machines.find((m) => String(m.type).toUpperCase() === 'IMPRESION');
  const activeOp = operators.find((o) => o.active);
  assert.ok(mImp && activeOp);

  // 8a. Discos + Polipropileno
  const numDiscos = `QA-PROD-DISCOS-${Date.now()}`;
  const resDiscos = await apiReq('/orders', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderNumber: numDiscos,
      clientId: clients[0].id,
      deliveryDate: '2026-12-30',
      workType: 'LAMINA',
      unit: 'Unidades',
      elaboratedProduct: 'Discos',
      machineIds: [mImp.id],
      operatorIds: [activeOp.id],
      operatorsText: `${activeOp.firstName} ${activeOp.lastName}`,
      products: [
        {
          productId: products[0].id,
          elaboratedProduct: 'Discos',
          plannedQty: '5000',
          materialType: 'Polipropileno',
        },
      ],
      technicalSpec: {
        lamina: 'Polipropileno',
        tacaRight: 'X',
        tacaLeft: '',
        printingRefiladoFinished: 'De pie',
      },
    },
  });
  assert.equal(resDiscos.status, 201, `Create Discos order failed: ${JSON.stringify(resDiscos.data)}`);
  const idDiscos = resDiscos.data.id;

  const detailDiscos = await apiReq(`/orders/${idDiscos}`, { token: adminAuth.token });
  assert.equal(detailDiscos.status, 200);
  assert.equal(detailDiscos.data.elaboratedProduct, 'Discos');
  assert.equal(detailDiscos.data.products[0].elaboratedProduct, 'Discos');
  assert.equal(detailDiscos.data.products[0].materialType, 'Polipropileno');
  assert.equal(detailDiscos.data.productId, products[0].id, 'FK histórica de catálogo Product debe mantenerse intacta');

  // 8b-2. Probar valor personalizado "Otro (especificar)" y persistencia real en DB
  const updOtro = await apiReq(`/orders/${idDiscos}`, {
    method: 'PUT',
    token: adminAuth.token,
    body: {
      orderNumber: numDiscos,
      clientId: clients[0].id,
      deliveryDate: '2026-12-30',
      workType: 'LAMINA',
      unit: 'Unidades',
      elaboratedProduct: 'Lámina Impresa Especial',
      machineIds: [mImp.id],
      operatorIds: [activeOp.id],
      operatorsText: `${activeOp.firstName} ${activeOp.lastName}`,
      products: [
        {
          productId: products[0].id,
          elaboratedProduct: 'Lámina Impresa Especial',
          plannedQty: '6000',
          materialType: 'Polipropileno',
        },
      ],
      technicalSpec: {
        lamina: 'Polipropileno',
        tacaRight: 'X',
        tacaLeft: '',
        printingRefiladoFinished: 'De pie',
      },
    },
  });
  assert.equal(updOtro.status, 200);
  const dbRow = await prisma.productionOrder.findUnique({ where: { id: idDiscos }, include: { products: true, technicalSpec: true } });
  assert.equal(dbRow.elaboratedProduct, 'Lámina Impresa Especial', 'Persistencia real en DB para Producto Elaborado personalizado');
  assert.equal(dbRow.products[0].elaboratedProduct, 'Lámina Impresa Especial');
  assert.equal(dbRow.products[0].materialType, 'Polipropileno');
  assert.equal(dbRow.technicalSpec.tacaRight, 'X', 'TACA Derecha sola persistida en DB');
  assert.equal(dbRow.technicalSpec.tacaLeft, null, 'TACA Izquierda vacía cuando se selecciona solo Derecha');

  // 8b-3. Volver a Mangas + BOPP + TACA Izquierda sola
  const updMangas = await apiReq(`/orders/${idDiscos}`, {
    method: 'PUT',
    token: adminAuth.token,
    body: {
      orderNumber: numDiscos,
      clientId: clients[0].id,
      deliveryDate: '2026-12-30',
      workType: 'LAMINA',
      unit: 'Unidades',
      elaboratedProduct: 'Mangas',
      machineIds: [mImp.id],
      operatorIds: [activeOp.id],
      operatorsText: `${activeOp.firstName} ${activeOp.lastName}`,
      products: [
        {
          productId: products[0].id,
          elaboratedProduct: 'Mangas',
          plannedQty: '6000',
          materialType: 'BOPP',
        },
      ],
      technicalSpec: {
        lamina: 'BOPP',
        tacaRight: '',
        tacaLeft: 'X',
        printingRefiladoFinished: 'De cabeza',
      },
    },
  });
  assert.equal(updMangas.status, 200, `Update Mangas failed: ${JSON.stringify(updMangas.data)}`);
  const detailMangas = await apiReq(`/orders/${idDiscos}`, { token: adminAuth.token });
  assert.equal(detailMangas.data.elaboratedProduct, 'Mangas');
  assert.equal(detailMangas.data.products[0].elaboratedProduct, 'Mangas');
  assert.equal(detailMangas.data.products[0].materialType, 'BOPP');
  assert.equal(detailMangas.data.technicalSpec.tacaRight, null);
  assert.equal(detailMangas.data.technicalSpec.tacaLeft, 'X');

  // 8c. Orden histórica (sin elaboratedProduct) sigue funcionando y abriendo normalmente
  const numHist = `QA-HIST-NULL-${Date.now()}`;
  const resHist = await apiReq('/orders', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderNumber: numHist,
      clientId: clients[0].id,
      deliveryDate: '2026-12-30',
      workType: 'LAMINA',
      unit: 'Metros',
      machineIds: [mImp.id],
      operatorsText: 'Histórico',
      products: [{ productId: products[0].id, plannedQty: '1200', materialType: 'COEX' }],
      technicalSpec: { lamina: 'COEX' },
    },
  });
  assert.equal(resHist.status, 201);
  const detailHist = await apiReq(`/orders/${resHist.data.id}`, { token: adminAuth.token });
  assert.equal(detailHist.status, 200);
  assert.equal(detailHist.data.elaboratedProduct, null);
  assert.equal(detailHist.data.products[0].materialType, 'COEX');

  // 8d. CSV export separa Producto Elaborado vs Material/Sustrato y Tipo de Material
  const csvRes = await apiReq('/orders/export-csv', { token: adminAuth.token });
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.raw.includes('Producto Elaborado'), 'CSV debe incluir columna Producto Elaborado');
  assert.ok(csvRes.raw.includes('Material / Sustrato Nombre'), 'CSV debe incluir columna Material / Sustrato Nombre');
  assert.ok(csvRes.raw.includes('Tipo de Material'), 'CSV debe incluir columna Tipo de Material');
  assert.ok(csvRes.raw.includes('Mangas'), 'CSV debe incluir el producto elaborado Mangas');
});

test('9. Flujo equivalente a orden 4728/26 (IMPRESION finalizada + REFILADO en proceso): reapertura de etapa, auditoría y bloqueo de cierre incoherente', async () => {
  const mImp = machines.find((m) => String(m.type).toUpperCase() === 'IMPRESION');
  const mRef = machines.find((m) => String(m.type).toUpperCase() === 'REFILADO');
  const activeOp = operators.find((o) => o.active);
  assert.ok(mImp && mRef && activeOp);

  const orderNum = `QA-4728-SIM-${Date.now()}`;
  const createRes = await apiReq('/orders', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderNumber: orderNum,
      clientId: clients[0].id,
      deliveryDate: '2026-12-31',
      workType: 'LAMINA',
      unit: 'Metros',
      elaboratedProduct: 'Discos',
      machineIds: [mImp.id, mRef.id],
      operatorIds: [activeOp.id],
      operatorsText: `${activeOp.firstName} ${activeOp.lastName}`,
      products: [{ productId: products[0].id, elaboratedProduct: 'Discos', plannedQty: '42000', materialType: 'BOPP' }],
      technicalSpec: {
        materialMeasure: '460/30',
        lamina: 'BOPP',
        tacaRight: 'X',
        tacaLeft: 'X',
        printingRefiladoFinished: 'De pie',
      },
    },
  });
  assert.equal(createRes.status, 201);
  const orderId = createRes.data.id;

  // Iniciar IMPRESION, guardar bobinas + tintas + métricas, y finalizar IMPRESION
  const startImp = await apiReq(`/orders/${orderId}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'START', machineId: mImp.id, operatorId: activeOp.id },
  });
  assert.equal(startImp.status, 200);

  const saveImp = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId,
      type: 'IMPRESION',
      machineId: mImp.id,
      operatorId: activeOp.id,
      metricEntries: [{ meters: 42000, scrapKg: 1.5, description: 'Impresión principal 4728 sim' }],
      materialLots: [{ lotNumber: `BOB-${orderNum}-1`, kg: 85.4, leftoverKg: 0, initialMeters: 42000, finalMeters: 0 }],
      inkUsages: [{ brand: 'SunChemical', inkType: 'Cyan Flexo', quantity: 4.2, unit: 'kg' }],
    },
  });
  assert.ok(saveImp.status === 200 || saveImp.status === 201, `Save IMPRESION failed: ${JSON.stringify(saveImp.data)}`);

  const finishImp = await apiReq(`/orders/${orderId}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' },
  });
  assert.equal(finishImp.status, 200, `Finish IMPRESION failed: ${JSON.stringify(finishImp.data)}`);

  // Iniciar REFILADO (queda en_proceso — mismo estado exacto que 4728/26 en producción)
  const startRef = await apiReq(`/orders/${orderId}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'REFILADO', action: 'START', machineId: mRef.id, operatorId: activeOp.id },
  });
  assert.equal(startRef.status, 200);

  // Reapertura de orden completa debe fallar porque la orden está "En proceso", no "Finalizadas"
  const fullReopenFail = await apiReq(`/orders/${orderId}/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Intento de reapertura completa sobre orden en proceso' },
  });
  assert.equal(fullReopenFail.status, 400, 'Reapertura completa no debe aplicarse sobre orden En proceso');

  // Reapertura individual de IMPRESION sin motivo debe fallar (400)
  const noReasonRes = await apiReq(`/orders/${orderId}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: '   ' },
  });
  assert.equal(noReasonRes.status, 400, 'Motivo obligatorio al reabrir etapa');

  // Reapertura individual de IMPRESION CON REFILADO en_proceso DEBE PERMITIRSE
  const reopenImp = await apiReq(`/orders/${orderId}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Corrección de datos de impresión solicitada por Belén (flujo equivalente 4728/26)' },
  });
  assert.equal(reopenImp.status, 200, `Stage reopen IMPRESION failed: ${JSON.stringify(reopenImp.data)}`);

  // Verificar preservación de bobinas/tintas/métricas y auditoría STAGE_REOPEN
  const afterReopen = await apiReq(`/orders/${orderId}`, { token: adminAuth.token });
  const impProc = afterReopen.data.processes.find((p) => p.type === 'IMPRESION' && p.status !== 'Planificada');
  assert.equal(impProc.status, 'en_proceso');
  assert.equal(impProc.materialLots.length, 1);
  assert.equal(impProc.inkUsages.length, 1);
  assert.ok(afterReopen.data.stageReopenHistory.length >= 1, 'Debe figurar historial de reapertura de etapa');

  const auditLogs = await prisma.systemAuditLog.findMany({
    where: { action: 'REOPEN_STAGE', details: { contains: orderNum } },
  });
  assert.ok(auditLogs.length >= 1, 'Debe existir registro de auditoría REOPEN_STAGE en SystemAuditLog');

  // Guardar avance en REFILADO e intentar finalizar REFILADO mientras IMPRESION está reabierta debe bloquearse (400)
  const saveRef = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId,
      type: 'REFILADO',
      machineId: mRef.id,
      operatorId: activeOp.id,
      metricEntries: [{ meters: 41800, scrapKg: 0.8, description: 'Refilado 4728 sim' }],
      refiladoData: { tacaRight: 'Derecha', tacaLeft: 'Izquierda', producedKg: 412.75 },
    },
  });
  assert.ok(saveRef.status === 200 || saveRef.status === 201);

  const blockedFinishRef = await apiReq(`/orders/${orderId}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'REFILADO', action: 'FINISH' },
  });
  assert.equal(blockedFinishRef.status, 409, 'No debe permitir finalizar REFILADO mientras IMPRESION previa está reabierta (409 Conflict)');

  // Re-finalizar IMPRESION y luego finalizar REFILADO sin duplicar bobinas ni tintas
  const reFinishImp = await apiReq(`/orders/${orderId}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' },
  });
  assert.equal(reFinishImp.status, 200, `Re-finish IMPRESION failed: ${JSON.stringify(reFinishImp.data)}`);

  const finishRef = await apiReq(`/orders/${orderId}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'REFILADO', action: 'FINISH' },
  });
  assert.equal(finishRef.status, 200, `Finish REFILADO failed: ${JSON.stringify(finishRef.data)}`);

  const finalCheck = await apiReq(`/orders/${orderId}`, { token: adminAuth.token });
  const finalImp = finalCheck.data.processes.find((p) => p.type === 'IMPRESION' && p.status !== 'Planificada');
  assert.equal(finalImp.materialLots.length, 1, 'No deben duplicarse bobinas al re-finalizar');
  assert.equal(finalImp.inkUsages.length, 1, 'No deben duplicarse tintas al re-finalizar');
});

test('10. Aislamiento estricto: esquema productivo silcar NO posee columnas de Iteración 2 ni Iteración 3', async () => {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'silcar'
      AND (
        (table_name = 'TechnicalSpec' AND column_name = 'printingRefiladoFinished')
        OR (table_name = 'ProductionOrder' AND column_name = 'elaboratedProduct')
        OR (table_name = 'OrderProduct' AND column_name = 'elaboratedProduct')
      )
  `);
  assert.equal(rows.length, 0, `SEGURIDAD: el esquema productivo silcar no debe haber sido modificado. Hallado: ${JSON.stringify(rows)}`);
});
