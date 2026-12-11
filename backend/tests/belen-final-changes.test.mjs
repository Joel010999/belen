import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const API_BASE = process.env.QA_API_BASE || 'http://127.0.0.1:3001/api';
const QA_DB_URL = process.env.DATABASE_URL;

if (!QA_DB_URL) {
  throw new Error('DATABASE_URL debe estar definida y apuntar al esquema QA aislado (silcar_qa_audit).');
}
if (!QA_DB_URL.includes('schema=silcar_qa_audit')) {
  throw new Error('SEGURIDAD QA: esta suite solo puede ejecutarse contra schema=silcar_qa_audit.');
}

const prisma = new PrismaClient({ datasources: { db: { url: QA_DB_URL } } });

async function apiReq(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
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

async function login(username, password) {
  const res = await apiReq('/auth/login', {
    method: 'POST',
    body: { username, password }
  });
  assert.equal(res.status, 200, `Login failed for ${username}: ${JSON.stringify(res.data)}`);
  return res.data;
}

let adminAuth;
let imp1Auth;
let vendedorAuth;
let machines;
let clients;
let products;
let operators;
let supplies;
const createdOrderIds = [];

test.before(async () => {
  adminAuth = await login('admin', 'admin123');
  imp1Auth = await login('impresora1', 'planta123');
  vendedorAuth = await login('vendedor', 'ventas123');

  const [mRes, cRes, pRes, oRes, sRes] = await Promise.all([
    apiReq('/machines', { token: adminAuth.token }),
    apiReq('/clients', { token: adminAuth.token }),
    apiReq('/products', { token: adminAuth.token }),
    apiReq('/operators', { token: adminAuth.token }),
    apiReq('/supplies', { token: adminAuth.token })
  ]);

  machines = mRes.data;
  clients = cRes.data;
  products = pRes.data;
  operators = oRes.data;
  supplies = sRes.data;

  assert.ok(machines.length >= 4, 'Expected seeded machines');
  assert.ok(clients.length >= 1, 'Expected seeded clients');
  assert.ok(products.length >= 1, 'Expected seeded products');
});

test.after(async () => {
  await prisma.$disconnect();
});

async function createTestOrder(prefix, stageTypes = ['IMPRESION', 'LAMINACION', 'REFILADO', 'CONFECCION']) {
  const uniqueNum = `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const selectedMachineIds = stageTypes
    .map((t) => machines.find((m) => String(m.type).toUpperCase() === t)?.id)
    .filter(Boolean);

  const res = await apiReq('/orders', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderNumber: uniqueNum,
      clientId: clients[0].id,
      productId: products[0].id,
      plannedQty: '100',
      unit: products[0].unit || 'UN',
      deliveryDate: '2026-12-20',
      machineIds: selectedMachineIds,
      workType: 'BOLSA_POUCH',
      observations: 'Orden automatizada QA Belén'
    }
  });
  assert.equal(res.status, 201, `Failed creating test order: ${JSON.stringify(res.data)}`);
  createdOrderIds.push(res.data.id);
  return res.data;
}

const getMachineId = (type) => machines.find((m) => String(m.type).toUpperCase() === type)?.id;

// =====================================================================
// BLOQUE 1: REAPERTURA DE ETAPAS INDIVIDUALES (Pruebas 1 a 8)
// =====================================================================

test('1-8. Reapertura de etapas: permisos, validaciones, auditoría, edición, refinalización y protección de etapas posteriores', async () => {
  const order = await createTestOrder('QA-REOPEN-STAGE');
  const impMachineId = getMachineId('IMPRESION');
  const lamMachineId = getMachineId('LAMINACION');
  const opId = operators[0]?.id;

  // 3a. No se puede reabrir una etapa en estado Planificada
  const reopenPlanned = await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Intento sobre planificada' }
  });
  assert.equal(reopenPlanned.status, 400);

  // Iniciar IMPRESION
  const startImp = await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'START', machineId: impMachineId, operatorId: opId }
  });
  assert.equal(startImp.status, 200);

  // 3b. No se puede reabrir una etapa en estado en_proceso
  const reopenInProgress = await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Intento sobre en_proceso' }
  });
  assert.equal(reopenInProgress.status, 400);

  // Cargar métricas iniciales y finalizar IMPRESION
  const saveImp = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      operatorId: opId,
      metricEntries: [{ meters: 500, scrapKg: 2, description: 'Tramo inicial' }],
      materialLots: [{ lotNumber: 'BOB-001', kg: 45.5, leftoverKg: 5.5, initialMeters: 500, finalMeters: 0 }],
      inkUsages: [{ brand: 'Sun Chemical', inkType: 'Cyan Flexo', quantity: 3.25, unit: 'kg' }]
    }
  });
  assert.equal(saveImp.status, 201, JSON.stringify(saveImp.data));

  const finishImp = await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' }
  });
  assert.equal(finishImp.status, 200);

  // Verificar que una etapa finalizada bloquea edición directa
  const blockedEdit = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      metricEntries: [{ meters: 999, scrapKg: 0 }]
    }
  });
  assert.equal(blockedEdit.status, 400, 'Finalized stage must reject direct edits');

  // 2. Usuarios sin permisos (MACHINE y VENDEDOR) no pueden reabrir etapa
  const reopenByMachine = await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: imp1Auth.token,
    body: { reason: 'Intento operario' }
  });
  assert.equal(reopenByMachine.status, 403);

  const reopenByVendedor = await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: vendedorAuth.token,
    body: { reason: 'Intento vendedor' }
  });
  assert.equal(reopenByVendedor.status, 403);

  // 4. Motivo obligatorio
  const reopenNoReason = await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: '  ' }
  });
  assert.equal(reopenNoReason.status, 400);

  // 1. ADMIN puede reabrir etapa finalizada
  const reopenReason = 'Operario registró mal peso de bobina y faltó cargar tinta blanca';
  const reopenOk = await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: reopenReason }
  });
  assert.equal(reopenOk.status, 200, JSON.stringify(reopenOk.data));
  assert.equal(reopenOk.data.stage, 'IMPRESION');
  assert.equal(reopenOk.data.process.status, 'en_proceso');

  // 5. Auditoría registra usuario, fecha, hora y motivo + orden conserva datos previos sin tocar otras etapas
  const detailAfterReopen = await apiReq(`/orders/${order.id}`, { token: adminAuth.token });
  assert.equal(detailAfterReopen.status, 200);
  assert.equal(detailAfterReopen.data.approvedPrinting, false);
  assert.equal(detailAfterReopen.data.status, 'En proceso');
  assert.ok(detailAfterReopen.data.stageReopenHistory.length >= 1, 'Expected stageReopenHistory');
  assert.equal(detailAfterReopen.data.stageReopenHistory[0].stage, 'IMPRESION');
  assert.equal(detailAfterReopen.data.stageReopenHistory[0].reason, reopenReason);
  assert.ok(detailAfterReopen.data.stageReopenHistory[0].date);
  assert.ok(detailAfterReopen.data.stageReopenHistory[0].adminName);

  // Verificar que otra etapa (LAMINACION) puede estar en_proceso pero NO puede finalizar si IMPRESION está abierta (coherencia de flujo)
  const startLamWhileImpReopened = await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'LAMINACION', action: 'START', machineId: lamMachineId, operatorId: opId }
  });
  assert.equal(startLamWhileImpReopened.status, 200);

  await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'LAMINACION',
      machineId: lamMachineId,
      metricEntries: [{ meters: 480, scrapKg: 1, description: 'Lam tramo 1' }]
    }
  });

  // 8a. Bloquear finalización de etapa posterior si etapa anterior está reabierta/abierta
  const finishLamBlocked = await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'LAMINACION', action: 'FINISH' }
  });
  assert.equal(finishLamBlocked.status, 409, 'Must block finishing LAMINACION while IMPRESION is open');

  // 6. Editar etapa reabierta (corregir metros y observaciones)
  const editReopened = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      operatorId: opId,
      metricEntries: [{ meters: 620, scrapKg: 1.5, description: 'Tramo corregido' }],
      materialLots: [{ lotNumber: 'BOB-001', kg: 48.25, leftoverKg: 4.25, initialMeters: 620, finalMeters: 0 }],
      inkUsages: [
        { brand: 'Sun Chemical', inkType: 'Cyan Flexo', quantity: 3.5, unit: 'kg' },
        { brand: 'Siegwerk', inkType: 'Blanco Base', quantity: 5.75, unit: 'kg' }
      ]
    }
  });
  assert.equal(editReopened.status, 201, JSON.stringify(editReopened.data));

  // 7. Finalizar nuevamente la etapa IMPRESION
  const refinalizeImp = await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' }
  });
  assert.equal(refinalizeImp.status, 200);

  // Ahora sí finalizar LAMINACION
  const finishLamOk = await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'LAMINACION', action: 'FINISH' }
  });
  assert.equal(finishLamOk.status, 200);

  // 8b. Bloquear reapertura de IMPRESION porque LAMINACION (etapa posterior) ya está finalizada
  const reopenImpBlockedByLam = await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Intento con etapa posterior finalizada' }
  });
  assert.equal(reopenImpBlockedByLam.status, 409, 'Must block reopening IMPRESION when LAMINACION is finalized');
  assert.match(reopenImpBlockedByLam.data.error, /Laminacion/i);

  // Reabrir LAMINACION (sin posteriores finalizadas) sí debe funcionar y NO tocar IMPRESION
  const reopenLamOk = await apiReq(`/orders/${order.id}/stages/LAMINACION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Corrección de laminación' }
  });
  assert.equal(reopenLamOk.status, 200);

  const checkIsolation = await apiReq(`/orders/${order.id}`, { token: adminAuth.token });
  assert.equal(checkIsolation.data.approvedPrinting, true, 'IMPRESION must stay finalized');
  assert.equal(checkIsolation.data.approvedLamination, false, 'LAMINACION must be reopened');
});

// =====================================================================
// BLOQUE 2: BOBINAS (Pruebas 9 a 12)
// =====================================================================

test('9-12. Bobinas: alta, edición de pesos, eliminación (incluyendo vaciado) y cero duplicados', async () => {
  const order = await createTestOrder('QA-BOBINAS', ['IMPRESION', 'REFILADO']);
  const impMachineId = getMachineId('IMPRESION');
  const refMachineId = getMachineId('REFILADO');

  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'START', machineId: impMachineId }
  });

  // 9. Alta de 2 bobinas de material
  const save1 = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      metricEntries: [{ meters: 300, scrapKg: 1 }],
      materialLots: [
        { lotNumber: 'B-101', kg: 30.5, leftoverKg: 2.5, initialMeters: 200, finalMeters: 0, observations: 'BOPP 20' },
        { lotNumber: 'B-102', kg: 28.0, leftoverKg: 0, initialMeters: 100, finalMeters: 0 }
      ]
    }
  });
  assert.equal(save1.status, 201);

  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' }
  });

  // Reabrir para corregir pesos y eliminar una bobina incorrecta
  await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Corregir peso B-101 y eliminar B-102 cargada por error' }
  });

  // 10 y 11. Modificar peso de B-101 y eliminar B-102
  const save2 = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      metricEntries: [{ meters: 300, scrapKg: 1 }],
      materialLots: [
        { lotNumber: 'B-101', kg: 33.75, leftoverKg: 3.25, initialMeters: 200, finalMeters: 0, observations: 'BOPP 20' }
      ]
    }
  });
  assert.equal(save2.status, 201);

  // 12. Guardar de nuevo idéntico y verificar cero duplicación de bobinas y sobrante no duplicado
  const save3 = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      metricEntries: [{ meters: 300, scrapKg: 1 }],
      materialLots: [
        { lotNumber: 'B-101', kg: 33.75, leftoverKg: 3.25, initialMeters: 200, finalMeters: 0, observations: 'BOPP 20 | Sobrante: 3.25 kg' }
      ]
    }
  });
  assert.equal(save3.status, 201);

  const detail = await apiReq(`/orders/${order.id}`, { token: adminAuth.token });
  const impProc = detail.data.processes.find((p) => p.type === 'IMPRESION' && p.status !== 'Planificada');
  assert.equal(impProc.materialLots.length, 1, 'Must have exactly 1 materialLot (no duplicates, B-102 removed)');
  assert.equal(impProc.materialLots[0].lotNumber, 'B-101');
  assert.equal(impProc.materialLots[0].kg, 33.75);
  assert.equal((impProc.materialLots[0].observations.match(/Sobrante:/g) || []).length, 1, 'Sobrante tag must not duplicate');

  // También probar eliminación completa de bobinas de salida en Refilado (bug histórico corregido)
  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' }
  });
  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'REFILADO', action: 'START', machineId: refMachineId }
  });
  await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'REFILADO',
      machineId: refMachineId,
      refiladoData: {
        producedKg: 52.4,
        outputBobbins: [
          { label: 'Bobina Salida 1', productName: 'Prod A', kg: 26.2 },
          { label: 'Bobina Salida 2', productName: 'Prod A', kg: 26.2 }
        ]
      }
    }
  });

  // Eliminar todas las bobinas de salida (array vacío)
  await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'REFILADO',
      machineId: refMachineId,
      refiladoData: {
        producedKg: 52.4,
        outputBobbins: []
      }
    }
  });

  const detailRef = await apiReq(`/orders/${order.id}`, { token: adminAuth.token });
  const refProc = detailRef.data.processes.find((p) => p.type === 'REFILADO' && p.status !== 'Planificada');
  assert.equal(refProc.refiladoData.outputBobbins.length, 0, 'Deleting all output bobbins must persist');
});

// =====================================================================
// BLOQUE 3: TINTAS (Pruebas 13 a 18)
// =====================================================================

test('13-18. Tintas: marca, tipo, cantidad/unidad, múltiples tintas, edición tras reapertura, cero duplicación y sin alterar stock', async () => {
  const order = await createTestOrder('QA-TINTAS', ['IMPRESION']);
  const impMachineId = getMachineId('IMPRESION');

  // Snapshot stock de insumos antes de cargar tintas
  const suppliesBefore = await prisma.currentStock.findMany({ where: { itemType: 'INSUMO' }, orderBy: { id: 'asc' } });
  const movCountBefore = await prisma.stockMovement.count({ where: { orderId: order.id } });

  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'START', machineId: impMachineId }
  });

  // Validación: falta marca -> 400
  const badInkBrand = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      inkUsages: [{ brand: '', inkType: 'Magenta', quantity: 2.5, unit: 'kg' }]
    }
  });
  assert.equal(badInkBrand.status, 400);

  // Validación: cantidad negativa -> 400
  const badInkQty = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      inkUsages: [{ brand: 'Siegwerk', inkType: 'Magenta', quantity: -1.5, unit: 'kg' }]
    }
  });
  assert.equal(badInkQty.status, 400);

  // 13-16. Registrar múltiples tintas independientes
  const saveInks = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      metricEntries: [{ meters: 800, scrapKg: 0 }],
      inkUsages: [
        { brand: 'Sun Chemical', inkType: 'Cyan Flexo', quantity: 4.25, unit: 'kg', lotNumber: 'LT-C1' },
        { brand: 'Siegwerk', inkType: 'Pantone 485C', quantity: 1.75, unit: 'L', lotNumber: 'LT-P4' },
        { brand: 'Flint', inkType: 'Blanco Cubritivo', quantity: 850, unit: 'g' }
      ]
    }
  });
  assert.equal(saveInks.status, 201, JSON.stringify(saveInks.data));

  // Finalizar y reabrir para corregir tintas
  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' }
  });
  await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Corregir cantidad de Cyan y eliminar Blanco' }
  });

  // 17. Corregir tintas tras reapertura
  await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      metricEntries: [{ meters: 800, scrapKg: 0 }],
      inkUsages: [
        { brand: 'Sun Chemical', inkType: 'Cyan Flexo', quantity: 4.8, unit: 'kg', lotNumber: 'LT-C1' },
        { brand: 'Siegwerk', inkType: 'Pantone 485C', quantity: 2.1, unit: 'L', lotNumber: 'LT-P4' }
      ]
    }
  });

  // 18. Finalizar nuevamente y verificar cero duplicación + stock de insumos intacto
  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' }
  });

  const detail = await apiReq(`/orders/${order.id}`, { token: adminAuth.token });
  const impProc = detail.data.processes.find((p) => p.type === 'IMPRESION' && p.status !== 'Planificada');
  assert.equal(impProc.inkUsages.length, 2, 'Expected 2 corrected inks without duplicates');
  assert.equal(impProc.inkUsages[0].brand, 'Sun Chemical');
  assert.equal(impProc.inkUsages[0].inkType, 'Cyan Flexo');
  assert.equal(impProc.inkUsages[0].quantity, 4.8);
  assert.equal(impProc.inkUsages[0].unit, 'kg');
  assert.equal(impProc.inkUsages[1].brand, 'Siegwerk');
  assert.equal(impProc.inkUsages[1].quantity, 2.1);
  assert.equal(impProc.inkUsages[1].unit, 'L');

  // Stock de insumos NO fue alterado por registro de tintas
  const suppliesAfter = await prisma.currentStock.findMany({ where: { itemType: 'INSUMO' }, orderBy: { id: 'asc' } });
  assert.deepEqual(
    suppliesAfter.map((s) => s.stockActual),
    suppliesBefore.map((s) => s.stockActual),
    'Ink production records must NOT alter supply stock automatically'
  );
  const movCountAfter = await prisma.stockMovement.count({ where: { orderId: order.id } });
  assert.equal(movCountAfter, movCountBefore, 'Ink records must not create stock movements');
});

// =====================================================================
// BLOQUE 4: MÉTRICAS Y KG EN REFILADORA Y CONFECCIÓN (Pruebas 19 a 25)
// =====================================================================

test('19-25. Métricas y KG de Refiladora y Confección: decimales, validaciones, visualización en detalle/histórico/CSV y cero duplicados', async () => {
  const order = await createTestOrder('QA-KG-REF-CONF', ['REFILADO', 'CONFECCION']);
  const refMachineId = getMachineId('REFILADO');
  const confMachineId = getMachineId('CONFECCION');

  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'REFILADO', action: 'START', machineId: refMachineId }
  });

  // 23. Validar rechazo de negativos y texto inválido en Refiladora
  const badRefNeg = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: { orderId: order.id, type: 'REFILADO', machineId: refMachineId, refiladoData: { producedKg: -12.5 } }
  });
  assert.equal(badRefNeg.status, 400);

  const badRefTxt = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: { orderId: order.id, type: 'REFILADO', machineId: refMachineId, refiladoData: { producedKg: 'abc' } }
  });
  assert.equal(badRefTxt.status, 400);

  // 20 y 22. Guardar KG Refiladora con decimales
  const saveRef = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'REFILADO',
      machineId: refMachineId,
      refiladoData: {
        producedKg: '312,75',
        exitSense: 'Bobinado exterior',
        outputBobbins: [{ label: 'Bobina 1', productName: products[0].name, kg: 156.35 }]
      },
      scrapEntries: [{ kg: 2.5, description: 'Refile lateral' }]
    }
  });
  assert.equal(saveRef.status, 201, JSON.stringify(saveRef.data));

  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'REFILADO', action: 'FINISH' }
  });

  // Reabrir Refilado, corregir KG y refinalizar -> sin duplicar
  await apiReq(`/orders/${order.id}/stages/REFILADO/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Ajuste de pesaje final de refiladora' }
  });

  await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'REFILADO',
      machineId: refMachineId,
      refiladoData: {
        producedKg: 318.45,
        exitSense: 'Bobinado exterior',
        outputBobbins: [{ label: 'Bobina 1', productName: products[0].name, kg: 159.2 }]
      },
      scrapEntries: [{ kg: 2.5, description: 'Refile lateral' }]
    }
  });

  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'REFILADO', action: 'FINISH' }
  });

  // CONFECCION
  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'CONFECCION', action: 'START', machineId: confMachineId }
  });

  // 23b. Rechazar negativos y texto inválido en Confección
  const badConfNeg = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: { orderId: order.id, type: 'CONFECCION', machineId: confMachineId, confeccionData: { producedKg: -5 } }
  });
  assert.equal(badConfNeg.status, 400);

  // 21 y 22. Guardar KG Confección con decimales
  const saveConf = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'CONFECCION',
      machineId: confMachineId,
      scrapKg: 1.25,
      confeccionData: {
        producedKg: 142.85,
        outputs: [{ productId: products[0].id, productName: products[0].name, bagQty: 4500 }]
      }
    }
  });
  assert.equal(saveConf.status, 201, JSON.stringify(saveConf.data));

  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'CONFECCION', action: 'FINISH' }
  });

  // 24 y 25. Verificar detalle, listado histórico y exportación CSV sin duplicados
  const detail = await apiReq(`/orders/${order.id}`, { token: adminAuth.token });
  const refProcs = detail.data.processes.filter((p) => p.type === 'REFILADO' && p.status !== 'Planificada');
  const confProcs = detail.data.processes.filter((p) => p.type === 'CONFECCION' && p.status !== 'Planificada');
  assert.equal(refProcs.length, 1);
  assert.equal(confProcs.length, 1);
  assert.equal(refProcs[0].refiladoData.producedKg, 318.45);
  assert.equal(confProcs[0].confeccionData.producedKg, 142.85);
  assert.equal(confProcs[0].confeccionData.outputs.length, 1);
  assert.equal(confProcs[0].confeccionData.outputs[0].bagQty, 4500);

  const listRes = await apiReq('/orders', { token: adminAuth.token });
  const listOrder = listRes.data.find((o) => o.id === order.id);
  assert.ok(listOrder);
  const listRef = listOrder.processes.find((p) => p.type === 'REFILADO' && p.status !== 'Planificada');
  const listConf = listOrder.processes.find((p) => p.type === 'CONFECCION' && p.status !== 'Planificada');
  assert.equal(listRef.refiladoData.producedKg, 318.45);
  assert.equal(listConf.confeccionData.producedKg, 142.85);

  const csvRes = await apiReq('/orders/export-csv', { token: adminAuth.token });
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.raw, /Etapa Refilado - Kg Producción/);
  assert.match(csvRes.raw, /Etapa Confeccion - Kg Producción/);
  assert.match(csvRes.raw, /318\.45/);
  assert.match(csvRes.raw, /142\.85/);
});

// =====================================================================
// BLOQUE 5: INTEGRIDAD DE STOCK, CONSUMOS, HISTÓRICAS Y REAPERTURA COMPLETA (Pruebas 26 a 31)
// =====================================================================

test('26-29. Integridad de stock, scrap, sobrantes, consumos idempotentes y producto terminado', async () => {
  const order = await createTestOrder('QA-STOCK-INT', ['IMPRESION']);
  const impMachineId = getMachineId('IMPRESION');
  const supply = supplies[0];

  // Asegurar CurrentStock de producto para medir variaciones exactas de scrap y producto terminado
  const prodStockBefore = await prisma.currentStock.upsert({
    where: { productId: products[0].id },
    update: {},
    create: { itemType: 'PRODUCTO', productId: products[0].id, stockActual: 500, unit: products[0].unit || 'UN' }
  });
  const initProdStock = prodStockBefore.stockActual;

  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'START', machineId: impMachineId }
  });

  // Guardar con scrap 10 kg y bobina con sobrante 5 kg (cargado 50 kg -> neto 45 kg)
  await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      metricEntries: [{ meters: 500, scrapKg: 10 }],
      materialLots: [{ lotNumber: 'LOT-S1', kg: 50, leftoverKg: 5, initialMeters: 0, finalMeters: 0 }]
    }
  });

  // Validar sobrante > kg rechazado (prueba 29)
  const badLeftover = await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      materialLots: [{ lotNumber: 'LOT-S1', kg: 10, leftoverKg: 15 }]
    }
  });
  assert.equal(badLeftover.status, 400);

  // Registrar consumo con idempotency key 2 veces -> no debe duplicar (prueba 27)
  const supplyStockBefore = await prisma.currentStock.findUnique({ where: { supplyId: supply.id } });
  const idemKey = `qa-idem-${Date.now()}`;
  const cons1 = await apiReq(`/orders/${order.id}/consumptions`, {
    method: 'POST',
    token: adminAuth.token,
    headers: { 'Idempotency-Key': idemKey },
    body: { type: 'PRINTING', consumptions: [{ supplyId: supply.id, realQty: 2.5, unit: 'kg', lotNumber: 'L1' }] }
  });
  assert.equal(cons1.status, 200);

  const cons2 = await apiReq(`/orders/${order.id}/consumptions`, {
    method: 'POST',
    token: adminAuth.token,
    headers: { 'Idempotency-Key': idemKey },
    body: { type: 'PRINTING', consumptions: [{ supplyId: supply.id, realQty: 2.5, unit: 'kg', lotNumber: 'L1' }] }
  });
  assert.equal(cons2.status, 200);
  assert.equal(cons2.data.idempotencyReplay, true);

  const supplyStockAfter = await prisma.currentStock.findUnique({ where: { supplyId: supply.id } });
  assert.equal(supplyStockAfter.stockActual, supplyStockBefore.stockActual - 2.5, 'Supply stock must deduct only once');

  // Finalizar IMPRESION y verificar que bloquea nuevos consumos mientras esté finalizada
  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' }
  });

  const consBlocked = await apiReq(`/orders/${order.id}/consumptions`, {
    method: 'POST',
    token: adminAuth.token,
    body: { type: 'PRINTING', consumptions: [{ supplyId: supply.id, realQty: 1, unit: 'kg' }] }
  });
  assert.equal(consBlocked.status, 400, 'Consumptions must be blocked on finalized stage');

  // Reabrir IMPRESION y corregir scrap de 10 kg a 4 kg -> stock debe recuperar 6 kg exactos y mantener 1 solo movimiento de scrap!
  await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Corrección de scrap de 10 kg a 4 kg' }
  });

  await apiReq('/orders/processes', {
    method: 'POST',
    token: adminAuth.token,
    body: {
      orderId: order.id,
      type: 'IMPRESION',
      machineId: impMachineId,
      metricEntries: [{ meters: 500, scrapKg: 4 }],
      materialLots: [{ lotNumber: 'LOT-S1', kg: 50, leftoverKg: 5, initialMeters: 0, finalMeters: 0 }]
    }
  });

  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' }
  });

  const prodAfterScrapFix = await prisma.currentStock.findUnique({ where: { productId: products[0].id } });
  assert.equal(prodAfterScrapFix.stockActual, initProdStock - 4, 'Scrap correction must adjust stock accurately');

  const scrapMovs = await prisma.stockMovement.findMany({
    where: { orderId: order.id, itemType: 'PRODUCTO', observations: { contains: 'Scrap detectado en etapa IMPRESION' } }
  });
  assert.equal(scrapMovs.length, 1, 'Must have exactly 1 net scrap stock movement');
  assert.equal(scrapMovs[0].qty, 4);

  const matMovs = await prisma.stockMovement.findMany({
    where: { orderId: order.id, itemType: 'MATERIAL' }
  });
  assert.equal(matMovs.length, 2, 'Must have exactly 1 consumption + 1 leftover return movement (no duplicates)');

  // 28 y 31. Finalizar orden completa -> Reabrir orden completa -> Finalizar nuevamente -> stock de producto terminado exactamente +100 (sin duplicar)
  const fin1 = await apiReq(`/orders/${order.id}/finalize`, { method: 'POST', token: adminAuth.token });
  assert.equal(fin1.status, 200);

  // Reapertura individual de etapa debe bloquearse si la orden completa está Finalizadas
  const reopenStageOnFinishedOrder = await apiReq(`/orders/${order.id}/stages/IMPRESION/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Intento sobre orden cerrada' }
  });
  assert.equal(reopenStageOnFinishedOrder.status, 400);

  const stockAfterFin1 = await prisma.currentStock.findUnique({ where: { productId: products[0].id } });
  assert.ok(Math.abs(stockAfterFin1.stockActual - (initProdStock - 4 + 100)) < 1e-6, `Expected ~${initProdStock - 4 + 100}, got ${stockAfterFin1.stockActual}`);

  // Reabrir orden completa
  const reopenOrder = await apiReq(`/orders/${order.id}/reopen`, {
    method: 'POST',
    token: adminAuth.token,
    body: { reason: 'Prueba regresión reapertura completa de orden' }
  });
  assert.equal(reopenOrder.status, 200);

  const stockAfterReopenOrder = await prisma.currentStock.findUnique({ where: { productId: products[0].id } });
  assert.ok(Math.abs(stockAfterReopenOrder.stockActual - (initProdStock - 4)) < 1e-6, 'Full order reopen must revert finished product stock');

  // Volver a finalizar etapa y orden completa
  await apiReq(`/orders/${order.id}/stage-action`, {
    method: 'POST',
    token: adminAuth.token,
    body: { stage: 'IMPRESION', action: 'FINISH' }
  });
  const fin2 = await apiReq(`/orders/${order.id}/finalize`, { method: 'POST', token: adminAuth.token });
  assert.equal(fin2.status, 200);

  const stockAfterFin2 = await prisma.currentStock.findUnique({ where: { productId: products[0].id } });
  assert.ok(Math.abs(stockAfterFin2.stockActual - (initProdStock - 4 + 100)) < 1e-6, 'Re-finalizing order must not duplicate finished stock');
});

// =====================================================================
// BLOQUE 6: COMPATIBILIDAD CON ÓRDENES HISTÓRICAS + AISLAMIENTO DE PRODUCCIÓN (Prueba 30 + verificación esquema silcar)
// =====================================================================

test('30. Compatibilidad con órdenes históricas (sin tintas ni producedKg) y aislamiento total del esquema silcar', async () => {
  const adminUser = await prisma.user.findUnique({ where: { username: 'admin' } });
  const histNum = `HIST-LEGACY-${Date.now()}`;

  // Insertar orden histórica directamente sin campos nuevos (producedKg = NULL, sin ProcessInkUsage)
  const legacyOrder = await prisma.productionOrder.create({
    data: {
      orderNumber: histNum,
      clientId: clients[0].id,
      productId: products[0].id,
      plannedQty: '250',
      unit: 'UN',
      deliveryDate: new Date('2026-06-01T00:00:00Z'),
      status: 'Finalizadas',
      closedAt: new Date('2026-06-02T15:00:00Z'),
      approvedPrinting: true,
      approvedRefilado: true,
      approvedConfeccion: true,
      creatorId: adminUser.id,
      observations: 'Orden histórica anterior a migración'
    }
  });

  const legacyRefProc = await prisma.productionProcess.create({
    data: {
      orderId: legacyOrder.id,
      type: 'REFILADO',
      status: 'finalizado',
      machineId: getMachineId('REFILADO'),
      startTime: new Date('2026-06-01T08:00:00Z'),
      endTime: new Date('2026-06-01T12:00:00Z'),
      scrapKg: 1.5
    }
  });
  await prisma.processRefilado.create({
    data: {
      processId: legacyRefProc.id,
      processedMeters: 1200,
      producedKg: null
    }
  });

  const legacyConfProc = await prisma.productionProcess.create({
    data: {
      orderId: legacyOrder.id,
      type: 'CONFECCION',
      status: 'finalizado',
      machineId: getMachineId('CONFECCION'),
      startTime: new Date('2026-06-01T13:00:00Z'),
      endTime: new Date('2026-06-01T17:00:00Z'),
      scrapKg: 0.5
    }
  });
  await prisma.processConfeccion.create({
    data: {
      processId: legacyConfProc.id,
      producedKg: null,
      outputs: {
        create: [{ productId: products[0].id, productName: products[0].name, bagQty: 250 }]
      }
    }
  });

  // Consultar detalle y listado: debe abrir sin errores ni exigir campos nuevos
  const detail = await apiReq(`/orders/${legacyOrder.id}`, { token: adminAuth.token });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.status, 'Finalizadas');
  const refP = detail.data.processes.find((p) => p.type === 'REFILADO');
  const confP = detail.data.processes.find((p) => p.type === 'CONFECCION');
  assert.equal(refP.refiladoData.producedKg, null);
  assert.equal(confP.confeccionData.producedKg, null);
  assert.deepEqual(refP.inkUsages, []);

  // Verificar que la orden histórica no fue alterada
  const rawCheck = await prisma.productionOrder.findUnique({ where: { id: legacyOrder.id } });
  assert.equal(rawCheck.status, 'Finalizadas');
  assert.equal(rawCheck.observations, 'Orden histórica anterior a migración');

  // Verificar aislamiento del esquema de producción solo cuando está habilitado explícitamente en QA local
  if (process.env.VERIFY_PROD_SCHEMA_ISOLATION === 'true') {
    const prodSchemaCheck = await prisma.$queryRawUnsafe(`
      SELECT
        (SELECT to_regclass('silcar."ProcessInkUsage"')::text) AS prod_ink_table,
        (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'silcar' AND table_name = 'ProcessRefilado' AND column_name = 'producedKg') AS prod_ref_kg_col
    `);
    assert.equal(prodSchemaCheck[0].prod_ink_table, null, 'Production schema must NOT have QA migration applied');
    assert.equal(prodSchemaCheck[0].prod_ref_kg_col, 0, 'Production schema must NOT have QA columns applied');
  }
});
