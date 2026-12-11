import crypto from 'crypto';
import prisma from '../lib/prisma';
import { getCurrentUsdExchangeRate, parseExchangeRate } from './exchangeRateService';

type ActorContext = {
  userId?: number;
  role?: string;
  machineId?: number;
};

// Development fallback for environments where IdempotencyRecord table is pending creation
// WARNING: This in-memory fallback does NOT guarantee persistence or multi-instance concurrency in production.
const inMemoryIdempotencyStore = new Map<string, { scope: string; payloadHash: string; responseBody: string; createdAt: Date }>();

const isPostgresEnvironment = (): boolean => {
  const url = process.env.DATABASE_URL || '';
  return url.startsWith('postgres://') || url.startsWith('postgresql://');
};

const acquireOrderRowLock = async (tx: any, orderId: number) => {
  if (isPostgresEnvironment()) {
    // In PostgreSQL, acquire pessimistic exclusive row lock dynamically within the active connection schema
    await tx.$queryRaw`SELECT id FROM "ProductionOrder" WHERE id = ${orderId} FOR UPDATE`;
  }
};

const computeConsumptionPayloadHash = (orderId: number, data: any) => {
  const normConsumptions = (Array.isArray(data?.consumptions) ? data.consumptions : [])
    .map((c: any) => ({
      supplyId: parseSafeInt(c.supplyId),
      colorName: normalizeQtyText(c.colorName),
      colorId: parseSafeInt(c.colorId),
      realQty: parseSafeFloat(c.realQty) || 0,
      lotNumber: normalizeQtyText(c.lotNumber),
      loads: normalizeQtyText(c.loads),
      endValue: normalizeQtyText(c.endValue),
      unit: normalizeQtyText(c.unit) || 'kg'
    }))
    .sort((a: any, b: any) => (a.supplyId || 0) - (b.supplyId || 0) || (a.colorName || '').localeCompare(b.colorName || ''));

  const payload = {
    orderId,
    type: String(data?.type || '').toUpperCase(),
    realMeters: data?.realMeters !== undefined ? parseSafeFloat(data.realMeters) : undefined,
    exchangeRate: data?.exchangeRate !== undefined ? parseSafeFloat(data.exchangeRate) : undefined,
    consumptions: normConsumptions
  };

  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
};

interface IdempotencyLookupResult {
  key: string;
  scope: string;
  payloadHash: string;
  responseBody: any;
  createdAt: Date;
}

const getIdempotencyRecord = async (tx: any, key: string): Promise<IdempotencyLookupResult | null> => {
  try {
    const record = await tx.idempotencyRecord.findUnique({ where: { key } });
    if (record) {
      let parsedBody = {};
      try {
        parsedBody = JSON.parse(record.responseBody);
      } catch {
        parsedBody = { raw: record.responseBody };
      }
      return {
        key: record.key,
        scope: record.scope,
        payloadHash: record.payloadHash,
        responseBody: parsedBody,
        createdAt: record.createdAt
      };
    }
  } catch (err: any) {
    // Fallback if table does not exist in legacy database
    const mem = inMemoryIdempotencyStore.get(key);
    if (mem) {
      let parsedBody = {};
      try {
        parsedBody = JSON.parse(mem.responseBody);
      } catch {
        parsedBody = { raw: mem.responseBody };
      }
      return {
        key,
        scope: mem.scope,
        payloadHash: mem.payloadHash,
        responseBody: parsedBody,
        createdAt: mem.createdAt
      };
    }
  }
  return null;
};

const saveIdempotencyRecord = async (
  tx: any,
  key: string,
  scope: string,
  payloadHash: string,
  responseBody: any
) => {
  const bodyStr = typeof responseBody === 'string' ? responseBody : JSON.stringify(responseBody);
  try {
    await tx.idempotencyRecord.create({
      data: {
        key,
        scope,
        payloadHash,
        responseBody: bodyStr,
        status: 'COMPLETED'
      }
    });
  } catch (err: any) {
    // If unique constraint violation or table missing, update memory fallback
    inMemoryIdempotencyStore.set(key, {
      scope,
      payloadHash,
      responseBody: bodyStr,
      createdAt: new Date()
    });
    // If error was NOT table missing (e.g. unique constraint violation from concurrent race), rethrow
    if (err?.code === 'P2002') {
      throw err;
    }
  }
};


const parseSafeInt = (val: any) => {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.trunc(val) : null;
  let str = String(val).trim();
  // If format is like "10.250" or "10,250", check for thousands separator vs decimal
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(str)) {
    // Argentine/Spanish format with dot as thousands separator: 10.250 -> 10250
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(str)) {
    // English format with comma as thousands separator: 10,250 -> 10250
    str = str.replace(/,/g, '');
  }
  const parsed = parseInt(str, 10);
  return isNaN(parsed) ? null : parsed;
};

const parseSafeFloat = (val: any) => {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  let str = String(val).trim();
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(str)) {
    // Argentine/Spanish format: 1.250,50 -> 1250.50
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(str)) {
    // English format: 1,250.50 -> 1250.50
    str = str.replace(/,/g, '');
  } else if (str.includes(',') && !str.includes('.')) {
    // Comma as single decimal separator: 12,5 -> 12.5
    str = str.replace(',', '.');
  }
  const parsed = parseFloat(str);
  return isNaN(parsed) ? null : parsed;
};

const createHttpError = (message: string, status = 400) => {
  const err: any = new Error(message);
  err.status = status;
  err.statusCode = status;
  return err;
};

const parseStrictFloat = (
  val: any,
  fieldLabel: string,
  options: { allowZero?: boolean; allowNull?: boolean } = {}
): number | null => {
  const { allowZero = true, allowNull = true } = options;

  if (val === null || val === undefined || (typeof val === 'string' && val.trim() === '')) {
    if (allowNull) return null;
    throw createHttpError(`${fieldLabel} es obligatorio.`, 400);
  }

  let normalized: string;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) {
      throw createHttpError(`${fieldLabel} debe ser un número válido.`, 400);
    }
    normalized = String(val);
  } else {
    let str = String(val).trim();
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(str)) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(str)) {
      str = str.replace(/,/g, '');
    } else if (str.includes(',') && !str.includes('.')) {
      str = str.replace(',', '.');
    }
    if (!/^-?\d+(\.\d+)?$/.test(str)) {
      throw createHttpError(`${fieldLabel} debe ser un número válido.`, 400);
    }
    normalized = str;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    throw createHttpError(`${fieldLabel} debe ser un número válido.`, 400);
  }
  if (parsed < 0) {
    throw createHttpError(`${fieldLabel} no puede ser un valor negativo.`, 400);
  }
  if (!allowZero && parsed === 0) {
    throw createHttpError(`${fieldLabel} debe ser mayor a cero.`, 400);
  }

  return Math.round(parsed * 10000) / 10000;
};

const parseStrictInt = (
  val: any,
  fieldLabel: string,
  options: { allowZero?: boolean; allowNull?: boolean } = {}
): number | null => {
  const { allowZero = true, allowNull = true } = options;
  if (val === null || val === undefined || (typeof val === 'string' && val.trim() === '')) {
    if (allowNull) return null;
    throw createHttpError(`${fieldLabel} es obligatorio.`, 400);
  }
  const floatVal = parseStrictFloat(val, fieldLabel, { allowZero, allowNull });
  if (floatVal === null) return null;
  if (!Number.isInteger(floatVal)) {
    throw createHttpError(`${fieldLabel} debe ser un número entero válido.`, 400);
  }
  return floatVal;
};

const stripLeftoverObservationTag = (obs?: string | null): string => {
  if (!obs) return '';
  return String(obs)
    .replace(/\s*\|\s*Sobrante:\s*[\d.,]+\s*kg/gi, '')
    .replace(/^Sobrante:\s*[\d.,]+\s*kg\s*(\|\s*)?/gi, '')
    .trim();
};

const normalizePrintingRefiladoFinished = (val: any): 'De pie' | 'De cabeza' | null => {
  if (val === null || val === undefined) return null;
  const trimmed = String(val).trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'de pie' || lower === 'de_pie' || lower === 'pie') return 'De pie';
  if (lower === 'de cabeza' || lower === 'de_cabeza' || lower === 'cabeza') return 'De cabeza';
  throw createHttpError('Trabajo terminado en Refiladora debe ser "De pie" o "De cabeza".', 400);
};

const composeTacaDerIzq = (tacaRight?: string | null, tacaLeft?: string | null, explicit?: string | null): string | null => {
  const hasRight = Boolean(tacaRight && String(tacaRight).trim());
  const hasLeft = Boolean(tacaLeft && String(tacaLeft).trim());
  if (hasRight && hasLeft) return 'Derecha e Izquierda';
  if (hasRight) return 'Derecha';
  if (hasLeft) return 'Izquierda';
  return normalizeQtyText(explicit);
};

const parseAndValidateInkUsages = (rawInks: any[] = []) => {
  const normalized: Array<{
    brand: string;
    inkType: string;
    quantity: number;
    unit: string;
    lotNumber: string | null;
    observations: string | null;
  }> = [];

  for (let i = 0; i < rawInks.length; i++) {
    const row = rawInks[i] || {};
    const brand = String(row.brand ?? '').trim();
    const inkType = String(row.inkType ?? row.type ?? row.name ?? '').trim();
    const rawQty = row.quantity;
    const hasQty = rawQty !== null && rawQty !== undefined && String(rawQty).trim() !== '';
    const unit = String(row.unit ?? 'kg').trim() || 'kg';
    const lotNumber = normalizeQtyText(row.lotNumber);
    const observations = normalizeQtyText(row.observations);

    if (!brand && !inkType && !hasQty && !lotNumber && !observations) {
      continue;
    }

    if (!brand) {
      throw createHttpError(`La marca de la tinta es obligatoria (tinta #${i + 1}).`, 400);
    }
    if (!inkType) {
      throw createHttpError(`El tipo o identificación de la tinta es obligatorio (tinta #${i + 1}).`, 400);
    }
    const quantity = parseStrictFloat(rawQty, `Cantidad de tinta #${i + 1}`, {
      allowZero: false,
      allowNull: false
    }) as number;

    normalized.push({
      brand,
      inkType,
      quantity,
      unit,
      lotNumber,
      observations
    });
  }

  return normalized;
};

const STAGE_SEQUENCE = ['IMPRESION', 'LAMINACION', 'REFILADO', 'CONFECCION'] as const;

const parseDateOnlyToUTC = (val?: string | Date | null): Date => {
  if (!val) return new Date();
  if (val instanceof Date) return val;
  const trimmed = String(val).trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return new Date(Date.UTC(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10), 0, 0, 0, 0));
  }
  const arMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (arMatch) {
    const [, d, m, y] = arMatch;
    return new Date(Date.UTC(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10), 0, 0, 0, 0));
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
};

const normalizeQtyText = (val: any) => {
  if (val === undefined || val === null) return null;
  const text = String(val).trim();
  return text.length > 0 ? text : null;
};

const normalizeStringFlag = (val: any): string | null => {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 'true' : null;
  const text = String(val).trim();
  if (text.toLowerCase() === 'false' || text === '0') return null;
  return text.length > 0 ? text : null;
};

const appendUniqueText = (current: string | null | undefined, next: string | null | undefined) => {
  const cleanNext = normalizeQtyText(next);
  if (!cleanNext) return current || null;

  const parts = String(current || '')
    .split(' / ')
    .map((part) => part.trim())
    .filter(Boolean);

  if (!parts.includes(cleanNext)) parts.push(cleanNext);
  return parts.join(' / ');
};

const normalizeRole = (role?: string) => {
  const normalized = String(role || 'ADMIN')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!normalized || normalized.includes('ADMIN')) return 'ADMIN';
  if (
    normalized === 'ENCARGADO_PLANTA' ||
    normalized === 'ENCARGADO' ||
    normalized.includes('ENCARGADO')
  ) {
    return 'ENCARGADO_PLANTA';
  }
  if (
    normalized === 'MACHINE' ||
    normalized.includes('MAQUINA') ||
    normalized.includes('OPERARIO') ||
    normalized.includes('PLANTA') ||
    normalized.includes('IMPRES') ||
    normalized.includes('LAMIN') ||
    normalized.includes('REFIL') ||
    normalized.includes('CONFE')
  ) {
    return 'MACHINE';
  }

  return normalized;
};

const ensureAdmin = (actor?: ActorContext) => {
  const role = normalizeRole(actor?.role);
  if (role !== 'ADMIN') {
    const err: any = new Error('Solo administración puede modificar la base de la orden');
    err.status = 403;
    err.statusCode = 403;
    throw err;
  }
};

const ensureProductionActor = (actor?: ActorContext) => {
  const role = normalizeRole(actor?.role);
  if (role !== 'ADMIN' && role !== 'MACHINE' && role !== 'ENCARGADO_PLANTA') {
    const err: any = new Error('Acceso denegado: se requieren permisos de administración o planta para esta operación');
    err.status = 403;
    err.statusCode = 403;
    throw err;
  }
};

const PROCESS_TYPE_LABELS: Record<string, string> = {
  IMPRESION: 'Impresion',
  LAMINACION: 'Laminacion',
  REFILADO: 'Refilado',
  CONFECCION: 'Confeccion'
};

const PROCESS_APPROVAL_FIELDS: Record<string, string> = {
  IMPRESION: 'approvedPrinting',
  LAMINACION: 'approvedLamination',
  REFILADO: 'approvedRefilado',
  CONFECCION: 'approvedConfeccion'
};

const TRANSACTION_OPTIONS = {
  maxWait: 10000,
  timeout: 30000
};

const parseProcessMetricEntries = (entries: any[] = []) =>
  entries
    .map((entry: any, idx: number) => {
      const meters = parseStrictFloat(entry.meters, `Metros del tramo #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0;
      const scrapKg = parseStrictFloat(entry.scrapKg, `Scrap (kg) del tramo #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0;
      const coilCount = parseStrictInt(entry.coilCount, `Cantidad de bobinas del tramo #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0;
      return {
        meters,
        scrapKg,
        coilCount,
        description: normalizeQtyText(entry.description)
      };
    })
    .filter((entry) => entry.meters > 0 || entry.scrapKg > 0 || entry.coilCount > 0);

const getProcessMetricTotals = (entries: any[] = []) => entries.reduce(
  (totals, entry) => ({
    meters: totals.meters + (entry.meters || 0),
    scrapKg: totals.scrapKg + (entry.scrapKg || 0),
    coilCount: totals.coilCount + (entry.coilCount || 0)
  }),
  { meters: 0, scrapKg: 0, coilCount: 0 }
);

const getFinishedStockData = (order: any) => {
  const fallbackProductId = order.productId ?? order.products?.[0]?.productId ?? null;
  const fallbackPlannedQty = order.plannedQty ?? order.products?.[0]?.plannedQty ?? null;
  const rawQty = fallbackPlannedQty === undefined || fallbackPlannedQty === null ? '' : String(fallbackPlannedQty);
  const qty = parseSafeFloat(rawQty.replace(/[^0-9.]/g, '')) || 0;

  return { productId: fallbackProductId, qty };
};

const getLatestProcessByType = (processes: any[] = [], type: string) =>
  processes
    .filter((process) => process.type === type && process.status !== 'Planificada')
    .sort((a, b) => new Date(b.updatedAt || b.endTime || b.startTime || 0).getTime() - new Date(a.updatedAt || a.endTime || a.startTime || 0).getTime())[0];

const enrichOrderOperationalState = (order: any) => {
  const processes = Array.isArray(order?.processes) ? order.processes : [];
  const plannedTypes = new Set(processes.map((process: any) => process.type));
  const latestPrinting = getLatestProcessByType(processes, 'IMPRESION');
  const latestLamination = getLatestProcessByType(processes, 'LAMINACION');
  const latestRefilado = getLatestProcessByType(processes, 'REFILADO');
  const latestConfeccion = getLatestProcessByType(processes, 'CONFECCION');

  let operationalStatus = 'PLANIFICADA';
  let currentStage: string | null = null;

  if (order.status === 'Entregadas') {
    operationalStatus = 'ENTREGADA';
  } else if (order.status === 'Finalizadas') {
    operationalStatus = 'FINALIZADA';
  } else if (order.approvedConfeccion) {
    operationalStatus = 'PENDIENTE_CONTROL';
    currentStage = 'CONFECCION';
  } else if (latestConfeccion) {
    currentStage = 'CONFECCION';
    operationalStatus = latestConfeccion.status === 'finalizado' ? 'CONFECCION_COMPLETA' : 'EN_CONFECCION';
  } else if (order.approvedRefilado) {
    operationalStatus = plannedTypes.has('CONFECCION') ? 'PENDIENTE_CONFECCION' : 'PENDIENTE_CONTROL';
    currentStage = plannedTypes.has('CONFECCION') ? 'CONFECCION' : 'REFILADO';
  } else if (latestRefilado) {
    currentStage = 'REFILADO';
    operationalStatus = latestRefilado.status === 'finalizado' ? 'REFILADO_COMPLETO' : 'EN_REFILADO';
  } else if (order.approvedLamination) {
    if (plannedTypes.has('REFILADO')) {
      operationalStatus = 'PENDIENTE_REFILADO';
      currentStage = 'REFILADO';
    } else if (plannedTypes.has('CONFECCION')) {
      operationalStatus = 'PENDIENTE_CONFECCION';
      currentStage = 'CONFECCION';
    } else {
      operationalStatus = 'PENDIENTE_CONTROL';
      currentStage = 'LAMINACION';
    }
  } else if (latestLamination) {
    currentStage = 'LAMINACION';
    operationalStatus = latestLamination.status === 'finalizado' ? 'LAMINACION_COMPLETA' : 'EN_LAMINACION';
  } else if (order.approvedPrinting) {
    if (plannedTypes.has('LAMINACION')) {
      operationalStatus = 'PENDIENTE_LAMINACION';
      currentStage = 'LAMINACION';
    } else if (plannedTypes.has('REFILADO')) {
      operationalStatus = 'PENDIENTE_REFILADO';
      currentStage = 'REFILADO';
    } else if (plannedTypes.has('CONFECCION')) {
      operationalStatus = 'PENDIENTE_CONFECCION';
      currentStage = 'CONFECCION';
    } else {
      operationalStatus = 'PENDIENTE_CONTROL';
      currentStage = 'IMPRESION';
    }
  } else if (latestPrinting) {
    currentStage = 'IMPRESION';
    operationalStatus = latestPrinting.status === 'finalizado' ? 'IMPRESION_COMPLETA' : 'EN_IMPRESION';
  } else if (plannedTypes.has('IMPRESION')) {
    operationalStatus = 'PENDIENTE_IMPRESION';
    currentStage = 'IMPRESION';
  } else if (plannedTypes.has('LAMINACION')) {
    operationalStatus = 'PENDIENTE_LAMINACION';
    currentStage = 'LAMINACION';
  } else if (plannedTypes.has('REFILADO')) {
    operationalStatus = 'PENDIENTE_REFILADO';
    currentStage = 'REFILADO';
  } else if (plannedTypes.has('CONFECCION')) {
    operationalStatus = 'PENDIENTE_CONFECCION';
    currentStage = 'CONFECCION';
  }

  return {
    ...order,
    currentStage,
    currentStageLabel: currentStage ? PROCESS_TYPE_LABELS[currentStage] || currentStage : null,
    operationalStatus
  };
};

export const createOrder = async (orderData: any, actor?: ActorContext) => {
  ensureAdmin(actor);

  const {
    orderNumber,
    clientId,
    productId,
    plannedQty,
    unit,
    creatorId,
    operatorIds,
    technicalSpec,
    colorOrders,
    products,
    machineIds,
    deliveryDate,
    specifications,
    observations,
    classification,
    workType,
    elaboratedProduct,
    hasSample,
    estimatedBagQty
  } = orderData;

  const finalCreatorId = creatorId ? parseInt(creatorId) : 1;
  const firstProduct = products && products.length > 0 ? products[0] : { productId, plannedQty, elaboratedProduct };
  const finalProductId = parseSafeInt(firstProduct?.productId ?? productId);
  const finalPlannedQty = normalizeQtyText(firstProduct?.plannedQty ?? plannedQty);
  const finalElaboratedProduct = normalizeQtyText(elaboratedProduct ?? firstProduct?.elaboratedProduct);

  if (!finalPlannedQty) {
    const err: any = new Error('La cantidad planificada es obligatoria');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const parsedQtyNum = parseFloat(String(finalPlannedQty).replace(',', '.'));
  if (isNaN(parsedQtyNum) || !Number.isFinite(parsedQtyNum) || parsedQtyNum <= 0) {
    const err: any = new Error('La cantidad planificada debe ser un número mayor a cero');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  if (products && Array.isArray(products)) {
    for (const prod of products) {
      if (!prod.productId) continue;
      const pQty = parseFloat(String(prod.plannedQty ?? '').replace(',', '.'));
      if (isNaN(pQty) || !Number.isFinite(pQty) || pQty <= 0) {
        const err: any = new Error('La cantidad planificada de cada producto debe ser mayor a cero');
        err.status = 400;
        err.statusCode = 400;
        throw err;
      }
    }
  }

  return await prisma.$transaction(async (tx) => {
    // 1. Create the base order
    const order = await tx.productionOrder.create({
      data: {
        orderNumber,
        clientId: parseInt(clientId),
        productId: finalProductId,
        classification,
        workType,
        elaboratedProduct: finalElaboratedProduct,
        hasSample: Boolean(hasSample),
        estimatedBagQty: parseSafeInt(estimatedBagQty),
        plannedQty: finalPlannedQty,
        unit,
        deliveryDate: deliveryDate ? parseDateOnlyToUTC(deliveryDate) : new Date(),
        creatorId: finalCreatorId,
        machineId: (machineIds && machineIds.length > 0) ? parseInt(machineIds[0]) : null,
        operatorsText: orderData.operatorsText,
        status: 'Órdenes por realizar',
        specifications,
        observations
      }
    });

    // 1.1 Create OrderProduct records
    if (products && Array.isArray(products)) {
      for (const prod of products) {
        if (!prod.productId) continue;
        await tx.orderProduct.create({
          data: {
            orderId: order.id,
            productId: parseInt(prod.productId),
            plannedQty: String(prod.plannedQty),
            materialType: prod.materialType || null,
            elaboratedProduct: normalizeQtyText(prod.elaboratedProduct ?? finalElaboratedProduct)
          }
        });
      }
    } else if (finalProductId) {
      await tx.orderProduct.create({
        data: {
          orderId: order.id,
          productId: finalProductId,
          plannedQty: finalPlannedQty || "",
          materialType: orderData.materialType || null,
          elaboratedProduct: finalElaboratedProduct
        }
      });
    }

    // 2. Associate operators if provided
    if (operatorIds && Array.isArray(operatorIds)) {
      for (const opId of operatorIds) {
        await tx.orderOperator.create({
          data: {
            orderId: order.id,
            operatorId: parseInt(opId)
          }
        });
      }
    }

    // 2.5 Associate machines as planned processes
    if (machineIds && Array.isArray(machineIds)) {
      for (const mId of machineIds) {
        const machine = await tx.machine.findUnique({ where: { id: parseInt(mId) } });
        if (machine) {
          await tx.productionProcess.create({
            data: {
              orderId: order.id,
              type: machine.type,
              status: 'Planificada',
              machineId: machine.id
            }
          });
        }
      }
    }

    // 3. Record stock movement (As 'RESERVA' or just audit)
    const qtyNum = parseSafeFloat(finalPlannedQty?.replace(/[^0-9.]/g, '')) || 0;
    if (finalProductId && qtyNum > 0) {
      await tx.stockMovement.create({
        data: {
          type: 'EGRESO',
          itemType: 'PRODUCTO',
          productId: finalProductId,
          qty: qtyNum,
          unit: unit || 'UN',
          sign: 0,
          orderId: order.id,
          observations: `Reserva para orden ${orderNumber}`
        }
      });
    }

    // 4. Create the technical specification linked to the order (Impresión y Refiladora independientes)
    if (technicalSpec) {
      const pieFlag = normalizeStringFlag(technicalSpec.pie);
      const cabezaFlag = normalizeStringFlag(technicalSpec.cabeza);
      const tacaRightFlag = normalizeStringFlag(technicalSpec.tacaRight);
      const tacaLeftFlag = normalizeStringFlag(technicalSpec.tacaLeft);
      const printingExitSense = normalizeQtyText(technicalSpec.printingExitSense);
      const printingRefiladoFinished = normalizePrintingRefiladoFinished(technicalSpec.printingRefiladoFinished);
      const refiladoExitSense = normalizeQtyText(technicalSpec.refiladoExitSense);
      const refiladoDePie =
        technicalSpec.refiladoDePie === true ? true : technicalSpec.refiladoDePie === false ? false : null;
      const refiladoDeCabeza =
        technicalSpec.refiladoDeCabeza === true ? true : technicalSpec.refiladoDeCabeza === false ? false : null;
      const refiladoTacaRight = normalizeStringFlag(technicalSpec.refiladoTacaRight);
      const refiladoTacaLeft = normalizeStringFlag(technicalSpec.refiladoTacaLeft);

      await tx.technicalSpec.create({
        data: {
          orderId: order.id,
          materialMeasure: technicalSpec.materialMeasure || null,
          cut: technicalSpec.cut || null,
          lamina: technicalSpec.lamina || null,
          meters: parseSafeFloat(technicalSpec.meters),
          tube: technicalSpec.tube || null,
          colorCount: parseSafeInt(technicalSpec.colorCount),
          pie: pieFlag,
          designName: technicalSpec.designName || null,
          cabeza: cabezaFlag,
          printingType: technicalSpec.printingType || null,
          printingExitSense,
          printingCoilDiameter: parseSafeFloat(technicalSpec.printingCoilDiameter),
          printingRefiladoFinished,
          tacaRight: tacaRightFlag,
          tacaLeft: tacaLeftFlag,
          clisheAlignment: technicalSpec.clisheAlignment || null,
          techObservations: technicalSpec.techObservations || null,
          refiladoExitSense,
          refiladoDePie,
          refiladoDeCabeza,
          refiladoTacaRight,
          refiladoTacaLeft,
          refiladoAnchoEspira: parseSafeFloat(technicalSpec.refiladoAnchoEspira),
          refiladoCoilDiameter: parseSafeFloat(technicalSpec.refiladoCoilDiameter),
          refiladoMeters: parseSafeFloat(technicalSpec.refiladoMeters),
          laminationStructure: technicalSpec.laminationStructure || null,
          laminationAdhesive: technicalSpec.laminationAdhesive || null,
          laminationReticulant: technicalSpec.laminationReticulant || null,
          laminationDiluent: technicalSpec.laminationDiluent || null,
          laminationViscosity: parseSafeFloat(technicalSpec.laminationViscosity),
          laminationOvenTemp: parseSafeFloat(technicalSpec.laminationOvenTemp),
          laminationCalenderTemp: parseSafeFloat(technicalSpec.laminationCalenderTemp),
          laminationAdhesiveLoad: parseSafeFloat(technicalSpec.laminationAdhesiveLoad),
          laminationObservations: technicalSpec.laminationObservations || null,
        }
      });
    }

    // 5. Create color sequence
    if (colorOrders && Array.isArray(colorOrders)) {
      for (let index = 0; index < colorOrders.length; index++) {
        const color = colorOrders[index];
        await tx.colorOrder.create({
          data: {
            orderId: order.id,
            sequence: parseSafeInt(color.sequence) || (index + 1),
            colorName: color.colorName ?? '',
            lotNumber: color.lotNumber ?? null,
            formula: color.formula ?? null,
            supplyId: parseSafeInt(color.supplyId ?? color.insumoId),
            changesToConsider: color.changesToConsider ?? null,
          }
        });
      }
    }

    return order;
  }, TRANSACTION_OPTIONS);
};

const buildMonthRange = (month?: string) => {
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return null;

  const [yearText, monthText] = month.split('-');
  const year = parseInt(yearText, 10);
  const monthIndex = parseInt(monthText, 10) - 1;

  if (Number.isNaN(year) || Number.isNaN(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return null;
  }

  const start = new Date(year, monthIndex, 1);
  const end = new Date(year, monthIndex + 1, 1);
  return { start, end };
};

export const getAllOrders = async (machineId?: number, month?: string) => {
  const where: any = {};
  const monthRange = buildMonthRange(month);

  if (machineId) {
    // If filtered by machine, show orders created ON that machine
    // OR orders that have a process on that machine
    where.OR = [
      { machineId },
      { processes: { some: { machineId } } }
    ];
  }

  if (monthRange) {
    where.createdAt = {
      gte: monthRange.start,
      lt: monthRange.end
    };
  }

  const orders = await prisma.productionOrder.findMany({
    where,
    include: {
      client: true,
      product: true,
      products: { include: { product: true } },
      technicalSpec: true,
      colorOrders: { orderBy: { sequence: 'asc' } },
      consumptions: { include: { supply: true } },
      machine: true,
      processes: {
        include: {
          printingData: true,
          laminationData: true,
          refiladoData: { include: { outputBobbins: true } },
          confeccionData: { include: { outputs: true } },
          materialLots: true,
          metricEntries: true,
          inkUsages: { orderBy: { id: 'asc' } }
        }
      },
      operators: {
        include: {
          operator: true
        }
      }
    },
    orderBy: {
      createdAt: 'desc'
    }
  });

  return orders.map(enrichOrderOperationalState);
};

export const getOrderById = async (id: number, actor?: ActorContext) => {
  if (isNaN(id) || id <= 0) {
    const err: any = new Error('ID de orden inválido');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const order = await prisma.productionOrder.findUnique({
    where: { id },
    include: {
      client: true,
      product: true,
      products: { include: { product: true } },
      technicalSpec: true,
      colorOrders: { orderBy: { sequence: 'asc' } },
      consumptions: { include: { supply: true } },
      machine: true,
      operators: {
        include: {
          operator: true
        }
      },
      checklists: {
        include: {
          items: true,
          operator: true
        }
      },
      qualityControls: true,
      finalInspections: {
        include: {
          inspectorUser: true
        },
        orderBy: {
          date: 'desc'
        }
      },
      processes: {
        include: {
          machine: true,
          operator: true,
          printingData: true,
          laminationData: true,
          refiladoData: { include: { outputBobbins: true } },
          confeccionData: { include: { outputs: true } },
          materialLots: true,
          metricEntries: {
            orderBy: {
              createdAt: 'asc'
            }
          },
          scrapEntries: {
            orderBy: {
              createdAt: 'asc'
            }
          },
          inkUsages: {
            orderBy: {
              id: 'asc'
            }
          },
          timeLogs: {
            include: {
              operator: true
            },
            orderBy: {
              startTime: 'asc'
            }
          }
        }
      },
    }
  });

  if (!order) return null;

  // Machine isolation check: a machine can only inspect orders assigned to it
  const role = normalizeRole(actor?.role);
  if (role === 'MACHINE' && actor?.machineId) {
    const isAssigned = order.machineId === actor.machineId || (order.processes || []).some((p: any) => p.machineId === actor.machineId);
    if (!isAssigned) {
      const err: any = new Error(`Acceso denegado: la orden #${order.orderNumber} no está asignada a su máquina`);
      err.status = 403;
      err.statusCode = 403;
      throw err;
    }
  }

  let reopenHistory: Array<{
    id: number;
    date: Date;
    adminId: number | null;
    adminName: string;
    adminUsername: string | null;
    reason: string;
    previousStatus: string;
    newStatus: string;
    reopenedStages: string[];
  }> = [];

  try {
    const auditLogs = await prisma.systemAuditLog.findMany({
      where: {
        action: 'REOPEN',
        entity: 'ProductionOrder',
        details: { contains: `"orderId":${id},` }
      },
      orderBy: { date: 'desc' }
    });

    reopenHistory = auditLogs.map((log: any) => {
      let parsed: any = {};
      try {
        parsed = log.details ? JSON.parse(log.details) : {};
      } catch {
        parsed = {};
      }
      return {
        id: log.id,
        date: log.date,
        adminId: parsed.adminId ?? log.userId ?? null,
        adminName: parsed.adminName || log.userStr || 'Administrador',
        adminUsername: parsed.adminUsername || null,
        reason: parsed.reason || '',
        previousStatus: parsed.previousStatus || 'Finalizadas',
        newStatus: parsed.newStatus || 'En proceso',
        reopenedStages: Array.isArray(parsed.reopenedStages) ? parsed.reopenedStages : []
      };
    });
  } catch (err) {
    console.warn('Could not load reopenHistory for order', id, err);
  }

  let stageReopenHistory: Array<{
    id: number;
    date: Date;
    processId: number | null;
    stage: string;
    stageLabel: string;
    adminId: number | null;
    adminName: string;
    adminUsername: string | null;
    reason: string;
    previousProcessStatus: string;
    newProcessStatus: string;
  }> = [];

  try {
    const stageAuditLogs = await prisma.systemAuditLog.findMany({
      where: {
        action: 'REOPEN_STAGE',
        entity: 'ProductionProcess',
        details: { contains: `"orderId":${id},` }
      },
      orderBy: { date: 'desc' }
    });

    stageReopenHistory = stageAuditLogs.map((log: any) => {
      let parsed: any = {};
      try {
        parsed = log.details ? JSON.parse(log.details) : {};
      } catch {
        parsed = {};
      }
      const stageCode = String(parsed.stage || '').toUpperCase();
      return {
        id: log.id,
        date: log.date,
        processId: parsed.processId ?? null,
        stage: stageCode,
        stageLabel: parsed.stageLabel || PROCESS_TYPE_LABELS[stageCode] || stageCode,
        adminId: parsed.adminId ?? log.userId ?? null,
        adminName: parsed.adminName || log.userStr || 'Administrador',
        adminUsername: parsed.adminUsername || null,
        reason: parsed.reason || '',
        previousProcessStatus: parsed.previousProcessStatus || 'finalizado',
        newProcessStatus: parsed.newProcessStatus || 'en_proceso'
      };
    });
  } catch (err) {
    console.warn('Could not load stageReopenHistory for order', id, err);
  }

  return {
    ...enrichOrderOperationalState(order),
    reopenHistory,
    stageReopenHistory
  };
};

export const createProcess = async (processData: any, actor?: ActorContext) => {
  ensureProductionActor(actor);

  const {
    orderId,
    type,
    machineId,
    operatorId,
    startTime,
    endTime,
    scrapKg,
    observations
  } = processData;

  const rawSpecific = processData.specificData || {};
  const specificData: any = {
    ...rawSpecific,
    ...(processData.printingData || {}),
    ...(processData.laminationData || {}),
    ...(processData.refiladoData || {}),
    ...(processData.confeccionData || {}),
    metricEntries: rawSpecific.metricEntries ?? processData.metricEntries,
    materialLots: rawSpecific.materialLots ?? processData.materialLots,
    scrapEntries: rawSpecific.scrapEntries ?? processData.scrapEntries,
    inkUsages: rawSpecific.inkUsages ?? processData.inkUsages,
    outputBobbins: rawSpecific.outputBobbins ?? processData.refiladoData?.outputBobbins ?? processData.outputBobbins,
    outputs: rawSpecific.outputs ?? processData.confeccionData?.outputs ?? processData.outputs
  };

  const stage = String(type || '').toUpperCase();

  return await prisma.$transaction(async (tx) => {
    // Validate machine authorization if actor is MACHINE
    await validateMachineStageAuthorization(actor, stage, tx);

    await acquireOrderRowLock(tx, parseInt(orderId));

    const order = await tx.productionOrder.findUnique({
      where: { id: parseInt(orderId) },
      include: { products: true, processes: true }
    });

    if (!order) {
      const err: any = new Error(`Order with ID ${orderId} not found`);
      err.status = 404;
      err.statusCode = 404;
      throw err;
    }

    if (order.status === 'Finalizadas' || order.status === 'Entregadas') {
      const err: any = new Error('La orden se encuentra finalizada. Un administrador debe reabrirla para continuar cargando información.');
      err.status = 400;
      err.statusCode = 400;
      throw err;
    }

    if (normalizeRole(actor?.role) === 'MACHINE' && actor?.machineId) {
      const isAssigned = order.machineId === actor.machineId || (order.processes || []).some((p: any) => p.machineId === actor.machineId);
      if (!isAssigned) {
        const err: any = new Error(`Acceso denegado: la orden #${order.orderNumber} no está asignada a su máquina`);
        err.status = 403;
        err.statusCode = 403;
        throw err;
      }
    }

    if (PROCESS_APPROVAL_FIELDS[stage] && isStageComplete(order, stage)) {
      throw createHttpError(
        `La etapa ${PROCESS_TYPE_LABELS[stage] || stage} ya se encuentra finalizada. Un administrador debe utilizar "Reabrir etapa" para modificar sus datos.`,
        400
      );
    }

    const existingInProgress = await tx.productionProcess.findFirst({
      where: {
        orderId: parseInt(orderId),
        type,
        status: 'en_proceso'
      },
      orderBy: { id: 'desc' }
    });
    const existingOperational = existingInProgress ?? await tx.productionProcess.findFirst({
      where: {
        orderId: parseInt(orderId),
        type,
        status: { not: 'Planificada' }
      },
      orderBy: { id: 'desc' }
    });

    const hasScrapEntriesPayload = type === 'REFILADO' && Array.isArray(specificData?.scrapEntries);
    const scrapEntries = hasScrapEntriesPayload
      ? specificData.scrapEntries
          .map((entry: any, idx: number) => ({
            kg: parseStrictFloat(entry.kg, `Scrap de refilado #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0,
            description: normalizeQtyText(entry.description)
          }))
          .filter((entry: any) => entry.kg > 0)
      : [];
    const scrapKgFromEntries = scrapEntries.reduce((acc: number, entry: any) => acc + entry.kg, 0);
    const hasMetricEntriesPayload = ['IMPRESION', 'LAMINACION'].includes(type) && Array.isArray(specificData?.metricEntries);
    const metricEntries = hasMetricEntriesPayload ? parseProcessMetricEntries(specificData.metricEntries) : [];
    const metricTotals = getProcessMetricTotals(metricEntries);

    const hasInkUsagesPayload = Array.isArray(specificData?.inkUsages);
    const parsedInkUsages = hasInkUsagesPayload ? parseAndValidateInkUsages(specificData.inkUsages) : [];

    const explicitScrapKg = (!hasMetricEntriesPayload && !hasScrapEntriesPayload && scrapKg !== undefined && scrapKg !== null && String(scrapKg).trim() !== '')
      ? (parseStrictFloat(scrapKg, 'Scrap (kg)', { allowZero: true, allowNull: true }) ?? 0)
      : null;

    // Pre-validate Refilado & Confeccion KG and bobbins BEFORE writing anything
    const hasRefiladoProducedKg = type === 'REFILADO' && specificData?.producedKg !== undefined;
    const refiladoProducedKg = hasRefiladoProducedKg
      ? parseStrictFloat(specificData.producedKg, 'KG de Refiladora', { allowZero: true, allowNull: true })
      : undefined;

    const hasConfeccionProducedKg = type === 'CONFECCION' && specificData?.producedKg !== undefined;
    const confeccionProducedKg = hasConfeccionProducedKg
      ? parseStrictFloat(specificData.producedKg, 'KG de Confección', { allowZero: true, allowNull: true })
      : undefined;

    const processPayload = {
      machineId: machineId ? parseInt(machineId) : existingOperational?.machineId ?? null,
      operatorId: operatorId ? parseInt(operatorId) : existingOperational?.operatorId ?? null,
      endTime: endTime ? new Date(endTime) : existingOperational?.endTime ?? null,
      scrapKg: hasMetricEntriesPayload
        ? metricTotals.scrapKg
        : hasScrapEntriesPayload
          ? scrapKgFromEntries
          : (explicitScrapKg !== null ? explicitScrapKg : existingOperational?.scrapKg ?? 0),
      observations: observations ?? existingOperational?.observations ?? null,
    };
    const previousScrapKg = existingOperational?.scrapKg || 0;
    const nextScrapKg = Number(processPayload.scrapKg) || 0;
    const scrapDeltaKg = Math.round((nextScrapKg - previousScrapKg) * 10000) / 10000;

    const process = existingOperational
      ? await tx.productionProcess.update({
          where: { id: existingOperational.id },
          data: {
            ...processPayload,
            status: endTime ? 'finalizado' : existingOperational.status
          }
        })
      : await tx.productionProcess.create({
          data: {
            orderId: parseInt(orderId),
            type,
            status: endTime ? 'finalizado' : 'en_proceso',
            machineId: machineId ? parseInt(machineId) : null,
            operatorId: operatorId ? parseInt(operatorId) : null,
            startTime: startTime ? new Date(startTime) : new Date(),
            endTime: endTime ? new Date(endTime) : null,
            scrapKg: Number(processPayload.scrapKg) || 0,
            observations,
          }
        });

    if (order.status !== 'Finalizadas' && order.status !== 'Entregadas') {
      await tx.productionOrder.update({
        where: { id: order.id },
        data: { status: 'En proceso' }
      });
    }

    // Save bobbins/lots used by the operator in any plant stage (idempotent replace).
    const materialLotsInput = Array.isArray(specificData.materialLots) ? specificData.materialLots : null;
    let savedMaterialLotsCount = 0;
    if (materialLotsInput) {
      await tx.materialLot.deleteMany({ where: { processId: process.id } });

      // Clean ONLY previous MATERIAL stock movements for this stage to preserve scrap movements & prevent duplicates
      await tx.stockMovement.deleteMany({
        where: {
          orderId: order.id,
          itemType: 'MATERIAL',
          observations: { contains: `en etapa ${type}` }
        }
      });

      for (let idx = 0; idx < materialLotsInput.length; idx++) {
        const lot = materialLotsInput[idx] || {};
        const lotNumberText = String(lot.lotNumber || '').trim();
        const initial = parseStrictFloat(lot.initialMeters, `Metros iniciales de bobina #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0;
        const added = parseStrictFloat(lot.addedMeters, `Metros agregados de bobina #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0;
        const final = parseStrictFloat(lot.finalMeters, `Metros finales de bobina #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0;
        const totalUsed = initial + added - final;
        const initialKg = parseStrictFloat(lot.kg, `Peso (kg) de bobina #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0;
        const leftoverKg = parseStrictFloat(lot.leftoverKg, `Kg sobrantes de bobina #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0;

        if (initialKg > 0 && leftoverKg > initialKg) {
          throw createHttpError(
            `El sobrante (${leftoverKg} kg) no puede ser mayor a la cantidad ingresada (${initialKg} kg) para el lote ${lotNumberText || 'S/N'}`,
            400
          );
        }

        if (totalUsed <= 0 && !lotNumberText && initialKg <= 0 && leftoverKg <= 0) continue;

        let finalObservations = stripLeftoverObservationTag(lot.observations);
        if (leftoverKg > 0) {
          finalObservations = finalObservations
            ? `${finalObservations} | Sobrante: ${leftoverKg} kg`
            : `Sobrante: ${leftoverKg} kg`;
        }

        await tx.materialLot.create({
          data: {
            processId: process.id,
            lotNumber: lotNumberText || `Bobina ${savedMaterialLotsCount + 1}`,
            kg: initialKg,
            initialMeters: initial,
            addedMeters: added,
            finalMeters: final,
            totalUsedMeters: totalUsed > 0 ? totalUsed : 0,
            observations: finalObservations || null
          }
        });
        savedMaterialLotsCount++;

        // Record material usage movement
        const usedKg = (initialKg > 0 && leftoverKg > 0)
          ? Math.max(0, initialKg - leftoverKg)
          : (totalUsed > 0 ? totalUsed : initialKg);

        if (usedKg > 0) {
          await tx.stockMovement.create({
            data: {
              type: 'EGRESO',
              itemType: 'MATERIAL',
              productId: order.productId,
              qty: usedKg,
              unit: 'KG',
              sign: -1,
              orderId: order.id,
              observations: `Consumo real en kg del lote ${lotNumberText || `Bobina ${savedMaterialLotsCount}`} en etapa ${type}`
            }
          });
        }

        // Record leftover return movement to stock if leftoverKg > 0
        if (leftoverKg > 0) {
          await tx.stockMovement.create({
            data: {
              type: 'Devolucion Produccion',
              source: `Orden #${order.orderNumber}`,
              itemType: 'MATERIAL',
              productId: order.productId,
              qty: leftoverKg,
              unit: 'KG',
              sign: 1,
              orderId: order.id,
              observations: `Sobrante devuelto a stock del lote ${lotNumberText || 'S/N'} en etapa ${type}: ${leftoverKg} kg`,
              pendingExport: true,
              exported: false
            }
          });
        }
      }
    }

    // Save inks used in this stage as independent records (no automatic stock deduction)
    if (hasInkUsagesPayload) {
      await tx.processInkUsage.deleteMany({ where: { processId: process.id } });

      for (const ink of parsedInkUsages) {
        await tx.processInkUsage.create({
          data: {
            processId: process.id,
            brand: ink.brand,
            inkType: ink.inkType,
            quantity: ink.quantity,
            unit: ink.unit,
            lotNumber: ink.lotNumber,
            observations: ink.observations
          }
        });
      }
    }

    if (hasMetricEntriesPayload) {
      await tx.processMetricEntry.deleteMany({ where: { processId: process.id } });

      for (const entry of metricEntries) {
        await tx.processMetricEntry.create({
          data: {
            processId: process.id,
            meters: entry.meters,
            scrapKg: entry.scrapKg,
            coilCount: entry.coilCount,
            description: entry.description
          }
        });
      }
    }

    const fallbackProductId = order.productId ?? order.products?.[0]?.productId ?? null;

    // Keep product scrap stock and movement strictly synchronized (supports both increases and corrections after reopen, zero duplicates)
    if (scrapDeltaKg !== 0 && fallbackProductId) {
      await tx.currentStock.updateMany({
        where: { productId: fallbackProductId },
        data: {
          stockActual: scrapDeltaKg > 0
            ? { decrement: scrapDeltaKg }
            : { increment: Math.abs(scrapDeltaKg) },
          lastUpdate: new Date()
        }
      });

      await tx.stockMovement.deleteMany({
        where: {
          orderId: order.id,
          itemType: 'PRODUCTO',
          observations: `Scrap detectado en etapa ${type}`
        }
      });

      if (nextScrapKg > 0) {
        await tx.stockMovement.create({
          data: {
            type: 'EGRESO',
            itemType: 'PRODUCTO',
            productId: fallbackProductId,
            qty: nextScrapKg,
            unit: 'KG',
            sign: -1,
            orderId: order.id,
            observations: `Scrap detectado en etapa ${type}`
          }
        });
      }
    }

    if (type === 'IMPRESION' && specificData) {
      const processedMeters = hasMetricEntriesPayload ? metricTotals.meters : parseSafeFloat(specificData.processedMeters);
      const explicitCoilCount = parseStrictInt(specificData.coilCount, 'Cantidad de bobinas', { allowZero: true, allowNull: true });
      const coilCount = (hasMetricEntriesPayload && metricTotals.coilCount > 0)
        ? metricTotals.coilCount
        : (explicitCoilCount !== null && explicitCoilCount > 0)
          ? explicitCoilCount
          : (savedMaterialLotsCount > 0 ? savedMaterialLotsCount : null);
      await tx.processPrinting.upsert({
        where: { processId: process.id },
        update: {
          exitSense: specificData.exitSense,
          coilDiameter: specificData.coilDiameter ? parseFloat(specificData.coilDiameter) : null,
          processedMeters: processedMeters || null,
          coilCount: coilCount || null,
        },
        create: {
          processId: process.id,
          exitSense: specificData.exitSense,
          coilDiameter: specificData.coilDiameter ? parseFloat(specificData.coilDiameter) : null,
          processedMeters: processedMeters || null,
          coilCount: coilCount || null,
        }
      });
    } else if (type === 'LAMINACION' && specificData) {
      const processedMeters = hasMetricEntriesPayload ? metricTotals.meters : parseSafeFloat(specificData.processedMeters);
      await tx.processLamination.upsert({
        where: { processId: process.id },
        update: {
          mixProportion: specificData.mixProportion,
          processedMeters: processedMeters || null,
        },
        create: {
          processId: process.id,
          mixProportion: specificData.mixProportion,
          processedMeters: processedMeters || null,
        }
      });
    } else if (type === 'REFILADO' && specificData) {
      const hasOutputBobbinsPayload = Array.isArray(specificData.outputBobbins);
      const validatedOutputBobbins: Array<{ label: string; productName: string | null; kg: number; notes: string | null }> = [];
      if (hasOutputBobbinsPayload) {
        for (let idx = 0; idx < specificData.outputBobbins.length; idx++) {
          const bobbin = specificData.outputBobbins[idx] || {};
          const label = String(bobbin.label || '').trim();
          const hasKg = bobbin.kg !== null && bobbin.kg !== undefined && String(bobbin.kg).trim() !== '';
          const notes = normalizeQtyText(bobbin.notes);
          if (!label && !hasKg && !notes) continue;
          const kg = parseStrictFloat(bobbin.kg, `Peso de bobina de salida #${idx + 1}`, { allowZero: true, allowNull: true });
          if (!label && (kg === null || kg === 0)) continue;
          if (kg === null || kg <= 0) {
            if (hasKg) {
              throw createHttpError(`El peso en kg de la bobina de salida #${idx + 1} debe ser mayor a cero.`, 400);
            }
            continue;
          }
          validatedOutputBobbins.push({
            label: label || `Bobina ${validatedOutputBobbins.length + 1}`,
            productName: normalizeQtyText(bobbin.productName),
            kg,
            notes
          });
        }
      }

      const explicitCoilCount = parseStrictInt(specificData.coilCount, 'Cantidad de bobinas', { allowZero: true, allowNull: true });
      const resolvedCoilCount = explicitCoilCount !== null && explicitCoilCount > 0
        ? explicitCoilCount
        : (hasOutputBobbinsPayload && validatedOutputBobbins.length > 0 ? validatedOutputBobbins.length : null);

      const normalizedRefTacaRight = normalizeStringFlag(specificData.tacaRight);
      const normalizedRefTacaLeft = normalizeStringFlag(specificData.tacaLeft);
      const resolvedTacaDerIzq = composeTacaDerIzq(
        normalizedRefTacaRight,
        normalizedRefTacaLeft,
        specificData.tacaDerIzq
      );

      const refiladoPayload: any = {
        exitSense: specificData.exitSense,
        tacaRight: normalizedRefTacaRight,
        tacaLeft: normalizedRefTacaLeft,
        dePie: typeof specificData.dePie === 'boolean' ? specificData.dePie : null,
        deCabeza: typeof specificData.deCabeza === 'boolean' ? specificData.deCabeza : null,
        deTripa: typeof specificData.deTripa === 'boolean' ? specificData.deTripa : undefined,
        anchoEspira: specificData.anchoEspira ? parseFloat(specificData.anchoEspira) : null,
        coilDiameter: specificData.coilDiameter ? parseFloat(specificData.coilDiameter) : null,
        processedMeters: specificData.processedMeters ? parseFloat(specificData.processedMeters) : null,
        coilCount: resolvedCoilCount,
        controlName: specificData.controlName,
        tacaDerIzq: resolvedTacaDerIzq,
        finalAnchoEspira: specificData.finalAnchoEspira ? parseFloat(specificData.finalAnchoEspira) : null,
        finalExitSense: specificData.finalExitSense,
        bobbinCountName: specificData.bobbinCountName,
      };
      if (hasRefiladoProducedKg) {
        refiladoPayload.producedKg = refiladoProducedKg;
      }

      const refilado = await tx.processRefilado.upsert({
        where: { processId: process.id },
        update: refiladoPayload,
        create: {
          processId: process.id,
          ...refiladoPayload,
        }
      });

      if (hasScrapEntriesPayload) {
        await tx.processScrapEntry.deleteMany({ where: { processId: process.id } });

        for (const entry of scrapEntries) {
          await tx.processScrapEntry.create({
            data: {
              processId: process.id,
              kg: entry.kg,
              description: entry.description
            }
          });
        }
      }

      if (hasOutputBobbinsPayload) {
        await tx.refiladoOutputBobbin.deleteMany({ where: { refiladoId: refilado.id } });

        for (const bobbin of validatedOutputBobbins) {
          await tx.refiladoOutputBobbin.create({
            data: {
              refiladoId: refilado.id,
              label: bobbin.label,
              productName: bobbin.productName,
              kg: bobbin.kg,
              notes: bobbin.notes
            }
          });
        }
      }
    } else if (type === 'CONFECCION' && specificData) {
      const confeccionUpdate: any = {};
      if (hasConfeccionProducedKg) {
        confeccionUpdate.producedKg = confeccionProducedKg;
      }

      const confeccion = await tx.processConfeccion.upsert({
        where: { processId: process.id },
        update: confeccionUpdate,
        create: {
          processId: process.id,
          ...(hasConfeccionProducedKg ? { producedKg: confeccionProducedKg } : {})
        }
      });

      if (Array.isArray(specificData.outputs)) {
        const validatedOutputs: Array<{ productId: number | null; productName: string; bagQty: number; notes: string | null }> = [];
        for (let idx = 0; idx < specificData.outputs.length; idx++) {
          const output = specificData.outputs[idx] || {};
          const productName = normalizeQtyText(output.productName);
          const rawBags = output.bagQty;
          const hasBags = rawBags !== null && rawBags !== undefined && String(rawBags).trim() !== '';
          if (!productName && !hasBags) continue;
          const bagQty = parseStrictInt(rawBags, `Cantidad de bolsas #${idx + 1}`, { allowZero: true, allowNull: true }) ?? 0;
          if (!productName || bagQty <= 0) continue;
          validatedOutputs.push({
            productId: parseSafeInt(output.productId),
            productName,
            bagQty,
            notes: normalizeQtyText(output.notes)
          });
        }

        await tx.processConfeccionOutput.deleteMany({ where: { confeccionId: confeccion.id } });

        for (const output of validatedOutputs) {
          await tx.processConfeccionOutput.create({
            data: {
              confeccionId: confeccion.id,
              productId: output.productId,
              productName: output.productName,
              bagQty: output.bagQty,
              notes: output.notes
            }
          });
        }
      }
    }

    return process;
  }, TRANSACTION_OPTIONS);
};

const getOrderedPlannedStages = (processes: any[] = []) => {
  const plannedTypes = new Set(processes.map((process: any) => process.type));
  return ['IMPRESION', 'LAMINACION', 'REFILADO', 'CONFECCION'].filter((stage) => plannedTypes.has(stage));
};

const isStageComplete = (order: any, stage: string) => {
  const approvalField = PROCESS_APPROVAL_FIELDS[stage];
  const latest = getLatestProcessByType(order.processes || [], stage);
  return Boolean(order?.[approvalField]) || latest?.status === 'finalizado';
};

const arePlannedStagesComplete = (order: any) => {
  const plannedStages = getOrderedPlannedStages(order.processes || []);
  if (plannedStages.length === 0) return false;
  return plannedStages.every((stage) => isStageComplete(order, stage));
};

const validateMachineStageAuthorization = async (actor: ActorContext | undefined, stage: string, tx: any) => {
  const role = normalizeRole(actor?.role);
  if (role === 'ADMIN' || role === 'ENCARGADO_PLANTA') {
    return;
  }

  if (role === 'MACHINE') {
    if (!actor?.machineId) {
      const err: any = new Error('Operación no autorizada: el usuario de planta no tiene una máquina asignada');
      err.status = 403;
      err.statusCode = 403;
      throw err;
    }

    const machine = await tx.machine.findUnique({
      where: { id: actor.machineId }
    });

    if (!machine) {
      const err: any = new Error(`Máquina ID ${actor.machineId} no encontrada`);
      err.status = 404;
      err.statusCode = 404;
      throw err;
    }

    const machineType = String(machine.type || '').toUpperCase();
    if (machineType !== stage.toUpperCase()) {
      const err: any = new Error(`Acceso denegado: máquina ${machine.name} (${machineType}) no está autorizada para la etapa ${stage}`);
      err.status = 403;
      err.statusCode = 403;
      throw err;
    }
    return;
  }

  const err: any = new Error(`Acceso denegado: el rol ${actor?.role || 'desconocido'} no tiene permisos para operar la etapa ${stage}`);
  err.status = 403;
  err.statusCode = 403;
  throw err;
};

const validateStagePrecedence = (order: any, stageToStart: string) => {
  const plannedStages = getOrderedPlannedStages(order.processes || []);
  const stageIndex = plannedStages.indexOf(stageToStart);

  if (stageIndex === -1) {
    if (plannedStages.length === 0) return;
    throw new Error(`La etapa ${stageToStart} no forma parte de la planificacion de esta orden`);
  }

  // Sequential stage blocking disabled: in plant operation, subsequent stages (e.g. LAMINACION)
  // can start processing partial rolls while the previous stage (e.g. IMPRESION) is still running.
};

const validateStageHasProductionMetrics = (process: any, stage: string, observations?: string) => {
  let hasProduction = false;

  if (stage === 'IMPRESION') {
    const meters = Number(process.printingData?.processedMeters) || 0;
    const coilCount = Number(process.printingData?.coilCount) || 0;
    const metricTotal = (process.metricEntries || []).reduce((acc: number, m: any) => acc + (Number(m.meters) || 0), 0);
    const hasLots = (process.materialLots || []).some((l: any) => (Number(l.kg) || 0) > 0 || (Number(l.totalUsedMeters) || 0) > 0);
    hasProduction = meters > 0 || coilCount > 0 || metricTotal > 0 || hasLots;
  } else if (stage === 'LAMINACION') {
    const meters = Number(process.laminationData?.processedMeters) || 0;
    const metricTotal = (process.metricEntries || []).reduce((acc: number, m: any) => acc + (Number(m.meters) || 0), 0);
    const hasLots = (process.materialLots || []).some((l: any) => (Number(l.kg) || 0) > 0 || (Number(l.totalUsedMeters) || 0) > 0);
    hasProduction = meters > 0 || metricTotal > 0 || hasLots;
  } else if (stage === 'REFILADO') {
    const meters = Number(process.refiladoData?.processedMeters) || 0;
    const producedKg = Number(process.refiladoData?.producedKg) || 0;
    const bobbins = (process.refiladoData?.outputBobbins || []).length;
    const scrapKg = Number(process.scrapKg) || 0;
    hasProduction = meters > 0 || producedKg > 0 || bobbins > 0 || scrapKg > 0;
  } else if (stage === 'CONFECCION') {
    const totalBags = (process.confeccionData?.outputs || []).reduce((acc: number, o: any) => acc + (Number(o.bagQty) || 0), 0);
    const producedKg = Number(process.confeccionData?.producedKg) || 0;
    hasProduction = totalBags > 0 || producedKg > 0;
  }

  if (!hasProduction) {
    const rawObs = String(observations || process.observations || '').trim();
    const defaultStartObs = `Inicio de ${PROCESS_TYPE_LABELS[stage] || stage}`;
    const cleanObs = rawObs === defaultStartObs ? '' : rawObs;
    if (!cleanObs || cleanObs.length < 5) {
      throw new Error(`No se puede finalizar ${PROCESS_TYPE_LABELS[stage] || stage} sin registrar produccion. Si se trata de un cierre excepcional o sin tirada, ingrese una observacion explicativa de al menos 5 caracteres.`);
    }
  }
};

export const updateStageAction = async (orderId: number, data: any, actor?: ActorContext) => {
  ensureProductionActor(actor);

  const stage = String(data.stage || data.type || '').toUpperCase();
  const action = String(data.action || '').toUpperCase();

  if (!PROCESS_APPROVAL_FIELDS[stage]) {
    throw new Error('Etapa invalida');
  }

  if (!['START', 'FINISH'].includes(action)) {
    throw new Error('Accion de etapa invalida');
  }

  return await prisma.$transaction(async (tx) => {
    // Acquire PostgreSQL row-level lock to prevent concurrent races on the same order
    await acquireOrderRowLock(tx, orderId);

    // 1. Authorize machine against requested stage
    await validateMachineStageAuthorization(actor, stage, tx);

    const order = await tx.productionOrder.findUnique({
      where: { id: orderId },
      include: {
        processes: {
          include: {
            printingData: true,
            laminationData: true,
            refiladoData: { include: { outputBobbins: true } },
            confeccionData: { include: { outputs: true } },
            metricEntries: true,
            materialLots: true
          }
        }
      }
    });

    if (!order) throw new Error('Orden no encontrada');
    if (order.status === 'Finalizadas' || order.status === 'Entregadas') {
      throw new Error('La orden ya fue cerrada');
    }

    const plannedProcess = order.processes.find((process: any) => process.type === stage && process.status === 'Planificada');
    const latestInProgress = order.processes
      .filter((process: any) => process.type === stage && process.status === 'en_proceso')
      .sort((a: any, b: any) => (b.startTime?.getTime?.() || 0) - (a.startTime?.getTime?.() || 0))[0];

    if (action === 'START') {
      if (isStageComplete(order, stage)) {
        throw new Error(`La etapa ${PROCESS_TYPE_LABELS[stage] || stage} ya fue finalizada`);
      }

      // 2. Validate stage precedence (cannot start if preceding planned stages are incomplete)
      validateStagePrecedence(order, stage);

      if (latestInProgress) {
        const currentMachineId = latestInProgress.machineId;
        const requestingMachineId = actor?.machineId ?? parseSafeInt(data.machineId);

        // Machine conflict check: if already in progress on a different machine
        if (normalizeRole(actor?.role) === 'MACHINE' && currentMachineId && actor?.machineId && currentMachineId !== actor.machineId) {
          const conflictErr: any = new Error(`Conflicto de asignacion: la etapa ${PROCESS_TYPE_LABELS[stage] || stage} ya esta en curso en otra maquina (ID ${currentMachineId})`);
          conflictErr.status = 409;
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        if (requestingMachineId && currentMachineId && requestingMachineId !== currentMachineId && normalizeRole(actor?.role) !== 'ADMIN') {
          const conflictErr: any = new Error(`Conflicto de asignacion: la etapa ${PROCESS_TYPE_LABELS[stage] || stage} ya esta en curso en la maquina ID ${currentMachineId}`);
          conflictErr.status = 409;
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        // Idempotent retry by the same machine or authorized user
        const nextOperatorId = parseSafeInt(data.operatorId);
        if (nextOperatorId && !latestInProgress.operatorId) {
          return await tx.productionProcess.update({
            where: { id: latestInProgress.id },
            data: { operatorId: nextOperatorId }
          });
        }
        return latestInProgress;
      }

      const process = await tx.productionProcess.create({
        data: {
          orderId,
          type: stage,
          status: 'en_proceso',
          machineId: actor?.machineId ?? parseSafeInt(data.machineId) ?? plannedProcess?.machineId ?? null,
          operatorId: parseSafeInt(data.operatorId),
          startTime: new Date(),
          scrapKg: 0,
          observations: data.observations || `Inicio de ${PROCESS_TYPE_LABELS[stage]}`
        }
      });

      await tx.productionOrder.update({
        where: { id: orderId },
        data: { status: 'En proceso' }
      });

      return process;
    }

    if (!latestInProgress) {
      // Idempotent retry: if stage was already completed, return existing finished process cleanly
      if (isStageComplete(order, stage)) {
        const latestFinished = order.processes
          .filter((process: any) => process.type === stage && process.status === 'finalizado')
          .sort((a: any, b: any) => (b.endTime?.getTime?.() || b.id || 0) - (a.endTime?.getTime?.() || a.id || 0))[0];

        if (latestFinished) {
          if (normalizeRole(actor?.role) === 'MACHINE' && latestFinished.machineId && actor?.machineId && latestFinished.machineId !== actor.machineId) {
            const err: any = new Error(`Acceso denegado: la etapa ${stage} pertenece a otra maquina (ID ${latestFinished.machineId})`);
            err.status = 403;
            err.statusCode = 403;
            throw err;
          }
          return latestFinished;
        }
      }

      throw new Error(`Primero inicia ${PROCESS_TYPE_LABELS[stage]} antes de marcarla terminada`);
    }

    // 2.5 Protect production flow coherence: cannot finalize a stage if an earlier planned stage is open/reopened
    const plannedStagesForFinish = getOrderedPlannedStages(order.processes || []);
    const finishStageIndex = plannedStagesForFinish.indexOf(stage);
    if (finishStageIndex > 0) {
      const incompletePreviousStages = plannedStagesForFinish
        .slice(0, finishStageIndex)
        .filter((prevStage) => !isStageComplete(order, prevStage));
      if (incompletePreviousStages.length > 0) {
        const prevLabels = incompletePreviousStages.map((s) => PROCESS_TYPE_LABELS[s] || s).join(', ');
        throw createHttpError(
          `No se puede finalizar la etapa ${PROCESS_TYPE_LABELS[stage] || stage} mientras existan etapas anteriores abiertas o sin finalizar (${prevLabels}). Finalice primero las etapas previas para mantener la coherencia del flujo productivo.`,
          409
        );
      }
    }

    // 3. Validate minimum production recorded or mandatory exceptional closure explanation
    validateStageHasProductionMetrics(latestInProgress, stage, data.observations);

    const process = await tx.productionProcess.update({
      where: { id: latestInProgress.id },
      data: {
        status: 'finalizado',
        endTime: new Date(),
        observations: data.observations || latestInProgress.observations
      }
    });

    await tx.productionOrder.update({
      where: { id: orderId },
      data: {
        [PROCESS_APPROVAL_FIELDS[stage]]: true,
        status: 'En proceso'
      }
    });

    return process;
  }, TRANSACTION_OPTIONS);
};

export const getDashboardStats = async (machineId?: number) => {
  const whereOrder: any = {};
  const whereProcess: any = {};

  if (machineId) {
    whereOrder.processes = { some: { machineId } };
    whereProcess.machineId = machineId;
  }

  const [
    openOrders,
    finishedOrders,
    pendingControl,
    pendingExport,
    stockItems,
    allProcesses,
    recentOrders
  ] = await Promise.all([
    prisma.productionOrder.count({ where: { ...whereOrder, status: { not: 'Finalizadas' } } }),
    prisma.productionOrder.count({ where: { ...whereOrder, status: 'Finalizadas' } }),
    prisma.productionOrder.count({ where: { ...whereOrder, status: 'Pendiente de Control' } }),
    prisma.stockMovement.count({ where: { exported: false } }),
    prisma.currentStock.findMany({ include: { product: true, supply: true } }),
    prisma.productionProcess.findMany({
      where: whereProcess,
      include: {
        materialLots: true,
        printingData: true,
        laminationData: true,
        refiladoData: { include: { outputBobbins: true } }
      }
    }),
    prisma.productionOrder.findMany({
      where: whereOrder,
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: { client: true, product: true }
    })
  ]);

  const productStockItems = stockItems.filter(item => Boolean(item.productId));
  const supplyStockItems = stockItems.filter(item => Boolean(item.supplyId));
  const availableStockMeters = productStockItems.reduce((acc, item) => acc + (item.stockActual || 0), 0);
  const availableStockKg = supplyStockItems.reduce((acc, item) => acc + (item.stockActual || 0), 0);
  const availableStock = availableStockKg;
  const lowStockAlerts = stockItems.filter(item => item.stockActual < (item.minStock ?? 100)).length;

  let totalProcessedMeters = 0;
  let totalScrapKg = 0;

  allProcesses.forEach(p => {
    totalScrapKg += p.scrapKg || 0;

    // Sum from material lots if they exist (Printing/Lamination)
    if (p.materialLots && p.materialLots.length > 0) {
      totalProcessedMeters += p.materialLots.reduce((acc, lot) => acc + (lot.totalUsedMeters || 0), 0);
    } else {
      // Fallback to specific stage data
      if (p.type === 'IMPRESION') totalProcessedMeters += p.printingData?.processedMeters || 0;
      else if (p.type === 'LAMINACION') totalProcessedMeters += p.laminationData?.processedMeters || 0;
      else if (p.type === 'REFILADO') totalProcessedMeters += p.refiladoData?.processedMeters || 0;
    }
  });

  // Calculate monthly produced kg using Argentina timezone (America/Argentina/Buenos_Aires)
  // Considers finished/operational output bobbins produced in current calendar month
  const now = new Date();
  const startOfMonthUtc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1, 3, 0, 0)); // 00:00 ART
  const endOfMonthUtc = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 1, 2, 59, 59, 999));

  let monthlyProducedKg = 0;
  allProcesses.forEach(p => {
    if (p.refiladoData?.outputBobbins && p.refiladoData.outputBobbins.length > 0) {
      p.refiladoData.outputBobbins.forEach((bobbin: any) => {
        const bobbinDate = bobbin.createdAt ? new Date(bobbin.createdAt) : (p.endTime ? new Date(p.endTime) : (p.startTime ? new Date(p.startTime) : null));
        if (bobbinDate && bobbinDate >= startOfMonthUtc && bobbinDate <= endOfMonthUtc) {
          monthlyProducedKg += Number(bobbin.kg || 0);
        }
      });
    }
  });

  return {
    stats: {
      openOrders,
      finishedOrders,
      pendingControl,
      pendingExport,
      availableStock,
      availableStockKg,
      availableStockMeters,
      lowStockAlerts,
      totalProcessedMeters,
      totalScrapKg,
      monthlyProducedKg: Math.round(monthlyProducedKg * 10) / 10
    },
    recentOrders
  };
};



export const getCostStats = async () => {
  const orders = await prisma.productionOrder.findMany({
    where: {
      consumptions: { some: {} }
    },
    include: {
      consumptions: { include: { supply: true } }
    },
    orderBy: { createdAt: 'desc' },
    take: 50
  });

  const stats = orders.map(o => {
    let plannedKg = 0;
    let realKg = 0;

    o.consumptions.forEach(c => {
      plannedKg += c.plannedQty || 0;
      realKg += c.realQty || 0;
    });

    const totalCostUsd = o.consumptions.reduce((acc, c: any) => {
      const unitPrice = c.unitPrice ?? c.supply?.price;
      const subtotal = c.calculatedCost ?? (unitPrice ? (c.realQty || 0) * unitPrice : 0);
      return acc + (subtotal || 0);
    }, 0);

    const totalCostArs = o.consumptions.reduce((acc, c: any) => {
      const unitPrice = c.unitPrice ?? c.supply?.price;
      const subtotalUsd = c.calculatedCost ?? (unitPrice ? (c.realQty || 0) * unitPrice : 0);
      const subtotalArs = c.calculatedCostArs ?? (c.exchangeRate && subtotalUsd ? subtotalUsd * c.exchangeRate : 0);
      return acc + (subtotalArs || 0);
    }, 0);

    let differencePercent: number | null = null;
    if (plannedKg > 0) {
      differencePercent = ((realKg - plannedKg) / plannedKg) * 100;
    } else if (realKg === 0) {
      differencePercent = 0;
    } else {
      differencePercent = null;
    }

    return {
      orderNumber: o.orderNumber,
      status: o.status,
      date: o.date,
      plannedKg,
      realKg,
      totalCostUsd,
      totalCostArs,
      difference: realKg - plannedKg,
      differencePercent
    };
  });

  return stats;
};

export const finalizeOrder = async (id: number, actor?: ActorContext) => {
  ensureProductionActor(actor);

  return await prisma.$transaction(async (tx) => {
    await acquireOrderRowLock(tx, id);

    const order = await tx.productionOrder.findUnique({
      where: { id },
      include: { processes: true, products: true }
    });

    if (!order) throw new Error("Orden no encontrada");
    if (order.status === 'Entregadas') throw new Error('La orden ya fue entregada');
    if (order.status === 'Finalizadas') return order;

    if (normalizeRole(actor?.role) === 'MACHINE' && !arePlannedStagesComplete(order)) {
      throw new Error('Para marcar producto terminado, primero deben completarse todas las etapas planificadas');
    }

    // Update order status
    const updatedOrder = await tx.productionOrder.update({
      where: { id },
      data: { status: 'Finalizadas', closedAt: new Date() }
    });

    const { productId: fallbackProductId, qty: qtyProduced } = getFinishedStockData(order);

    if (fallbackProductId && qtyProduced > 0) {
      // Idempotency guard: ensure net finished product stock is never added twice for the same order
      const existingFinishedMovements = await tx.stockMovement.findMany({
        where: {
          orderId: order.id,
          itemType: 'PRODUCTO',
          productId: fallbackProductId,
          type: { in: ['INGRESO', 'AJUSTE'] }
        }
      });

      const netFinishedQty = existingFinishedMovements.reduce(
        (acc: number, mov: any) => acc + (Number(mov.qty || 0) * Number(mov.sign || 0)),
        0
      );

      const qtyToAdd = Math.max(0, qtyProduced - netFinishedQty);

      if (qtyToAdd > 0) {
        // Increase product stock
        await tx.currentStock.upsert({
          where: { productId: fallbackProductId },
          update: {
            stockActual: { increment: qtyToAdd },
            lastUpdate: new Date()
          },
          create: {
            productId: fallbackProductId,
            stockActual: qtyToAdd,
            itemType: 'PRODUCTO',
            unit: order.unit,
            lastUpdate: new Date()
          }
        });

        // Record stock movement
        await tx.stockMovement.create({
          data: {
            type: 'INGRESO',
            itemType: 'PRODUCTO',
            productId: fallbackProductId,
            qty: qtyToAdd,
            unit: order.unit,
            sign: 1,
            orderId: order.id,
            observations: `Producción finalizada de orden ${order.orderNumber}`
          }
        });
      }
    }

    return updatedOrder;
  }, TRANSACTION_OPTIONS);
};

export const reopenFinishedOrder = async (id: number, reason?: string, actor?: ActorContext) => {
  ensureAdmin(actor);

  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw new Error('Debe indicar un motivo obligatorio para reabrir la orden (mínimo 3 caracteres).');
  }

  return await prisma.$transaction(async (tx) => {
    await acquireOrderRowLock(tx, id);

    const order = await tx.productionOrder.findUnique({
      where: { id },
      include: {
        products: true,
        processes: true
      }
    });

    if (!order) throw new Error('Orden no encontrada');
    if (order.status === 'Entregadas') throw new Error('No se puede reabrir una orden que ya fue entregada');
    if (order.status !== 'Finalizadas') {
      throw new Error('Solo se pueden reabrir órdenes que se encuentren en estado Finalizadas');
    }

    const previousStatus = order.status;
    const { productId, qty } = getFinishedStockData(order);

    // Check net finished-product stock added by previous finalization(s) to avoid duplicate reversals
    if (productId && qty > 0) {
      const productMovements = await tx.stockMovement.findMany({
        where: {
          orderId: order.id,
          itemType: 'PRODUCTO',
          productId,
          type: { in: ['INGRESO', 'AJUSTE'] }
        }
      });

      const netFinishedQty = productMovements.reduce(
        (acc: number, mov: any) => acc + (Number(mov.qty || 0) * Number(mov.sign || 0)),
        0
      );

      if (netFinishedQty > 0) {
        const revertQty = Math.min(qty, netFinishedQty);
        await tx.currentStock.upsert({
          where: { productId },
          update: {
            stockActual: { decrement: revertQty },
            lastUpdate: new Date(),
            updateSource: `Reapertura orden ${order.orderNumber}`
          },
          create: {
            productId,
            stockActual: -revertQty,
            itemType: 'PRODUCTO',
            unit: order.unit,
            lastUpdate: new Date(),
            updateSource: `Reapertura orden ${order.orderNumber}`
          }
        });

        await tx.stockMovement.create({
          data: {
            type: 'AJUSTE',
            itemType: 'PRODUCTO',
            productId,
            qty: revertQty,
            unit: order.unit,
            sign: -1,
            orderId: order.id,
            observations: `Reversión de producto terminado por reapertura de orden ${order.orderNumber}. Motivo: ${cleanReason}`
          }
        });
      }
    }

    // Reactivate finalized operational stages to 'en_proceso' preserving 100% of metrics, lots, times, checklists & quality records
    const finalizedProcesses = (order.processes || []).filter((p: any) => p.status === 'finalizado');
    const reopenedStages: string[] = [];

    for (const proc of finalizedProcesses) {
      await tx.productionProcess.update({
        where: { id: proc.id },
        data: {
          status: 'en_proceso',
          endTime: null
        }
      });
      if (!reopenedStages.includes(proc.type)) {
        reopenedStages.push(proc.type);
      }
    }

    const hasOperationalProcess = (order.processes || []).some((p: any) => p.status !== 'Planificada');
    const newStatus = hasOperationalProcess ? 'En proceso' : 'Órdenes por realizar';

    const updatedOrder = await tx.productionOrder.update({
      where: { id },
      data: {
        status: newStatus,
        closedAt: null,
        approvedPrinting: false,
        approvedLamination: false,
        approvedRefilado: false,
        approvedConfeccion: false
      }
    });

    const adminUser = actor?.userId
      ? await tx.user.findUnique({
          where: { id: actor.userId },
          select: { id: true, username: true, name: true }
        })
      : null;

    await tx.systemAuditLog.create({
      data: {
        userId: adminUser?.id ?? actor?.userId ?? null,
        userStr: adminUser ? `${adminUser.name} (${adminUser.username})` : 'Administrador',
        action: 'REOPEN',
        entity: 'ProductionOrder',
        details: JSON.stringify({
          orderId: order.id,
          orderNumber: order.orderNumber,
          adminId: adminUser?.id ?? actor?.userId ?? null,
          adminUsername: adminUser?.username ?? null,
          adminName: adminUser?.name ?? 'Administrador',
          reason: cleanReason,
          previousStatus,
          newStatus,
          reopenedStages,
          reopenedAt: new Date().toISOString()
        })
      }
    });

    return updatedOrder;
  }, TRANSACTION_OPTIONS);
};

export const reopenStage = async (
  orderId: number,
  rawStage: string,
  reason?: string,
  actor?: ActorContext
) => {
  ensureAdmin(actor);

  if (isNaN(orderId) || orderId <= 0) {
    throw createHttpError('ID de orden inválido.', 400);
  }

  const stage = String(rawStage || '').trim().toUpperCase();
  if (!PROCESS_APPROVAL_FIELDS[stage]) {
    throw createHttpError('Etapa inválida. Debe ser IMPRESION, LAMINACION, REFILADO o CONFECCION.', 400);
  }

  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw createHttpError('Debe indicar un motivo obligatorio para reabrir la etapa (mínimo 3 caracteres).', 400);
  }

  return await prisma.$transaction(async (tx) => {
    await acquireOrderRowLock(tx, orderId);

    const order = await tx.productionOrder.findUnique({
      where: { id: orderId },
      include: {
        processes: {
          orderBy: { id: 'asc' }
        }
      }
    });

    if (!order) {
      throw createHttpError('Orden no encontrada.', 404);
    }

    if (order.status === 'Entregadas') {
      throw createHttpError('No se puede reabrir una etapa de una orden que ya fue entregada.', 400);
    }

    if (order.status === 'Finalizadas') {
      throw createHttpError(
        'La orden completa se encuentra finalizada. Para editar una etapa de una orden cerrada, primero utilice la acción "Reabrir orden".',
        400
      );
    }

    if (!isStageComplete(order, stage)) {
      throw createHttpError(
        `Solo se pueden reabrir etapas finalizadas. La etapa ${PROCESS_TYPE_LABELS[stage] || stage} no se encuentra finalizada.`,
        400
      );
    }

    // Protección de etapas posteriores: bloquear si existen etapas posteriores ya finalizadas
    const stageIdx = STAGE_SEQUENCE.indexOf(stage as any);
    const finalizedLaterStages = STAGE_SEQUENCE.slice(stageIdx + 1).filter((laterStage) =>
      isStageComplete(order, laterStage)
    );

    if (finalizedLaterStages.length > 0) {
      const laterLabels = finalizedLaterStages.map((s) => PROCESS_TYPE_LABELS[s] || s).join(', ');
      throw createHttpError(
        `No se puede reabrir la etapa ${PROCESS_TYPE_LABELS[stage] || stage} porque existen etapas posteriores ya finalizadas (${laterLabels}). Para proteger la consistencia del flujo productivo, primero debe reabrir las etapas posteriores en orden inverso.`,
        409
      );
    }

    const finalizedProc = (order.processes || [])
      .filter((p: any) => p.type === stage && p.status === 'finalizado')
      .sort((a: any, b: any) => (b.id || 0) - (a.id || 0))[0];

    const anyOperationalProc = finalizedProc ?? (order.processes || [])
      .filter((p: any) => p.type === stage && p.status !== 'Planificada')
      .sort((a: any, b: any) => (b.id || 0) - (a.id || 0))[0];

    const plannedProc = (order.processes || []).find(
      (p: any) => p.type === stage && p.status === 'Planificada'
    );

    const previousProcessStatus = anyOperationalProc?.status || 'finalizado';

    const reopenedProcess = anyOperationalProc
      ? await tx.productionProcess.update({
          where: { id: anyOperationalProc.id },
          data: {
            status: 'en_proceso',
            endTime: null
          }
        })
      : await tx.productionProcess.create({
          data: {
            orderId: order.id,
            type: stage,
            status: 'en_proceso',
            machineId: plannedProc?.machineId ?? order.machineId ?? null,
            startTime: new Date(),
            scrapKg: 0,
            observations: `Etapa reabierta por administración: ${cleanReason}`
          }
        });

    // Act exclusively on the selected stage approval flag; keep all other stages untouched
    await tx.productionOrder.update({
      where: { id: order.id },
      data: {
        [PROCESS_APPROVAL_FIELDS[stage]]: false,
        status: 'En proceso'
      }
    });

    const adminUser = actor?.userId
      ? await tx.user.findUnique({
          where: { id: actor.userId },
          select: { id: true, username: true, name: true }
        })
      : null;

    const reopenedAt = new Date().toISOString();
    const auditLog = await tx.systemAuditLog.create({
      data: {
        userId: adminUser?.id ?? actor?.userId ?? null,
        userStr: adminUser ? `${adminUser.name} (${adminUser.username})` : 'Administrador',
        action: 'REOPEN_STAGE',
        entity: 'ProductionProcess',
        details: JSON.stringify({
          orderId: order.id,
          orderNumber: order.orderNumber,
          processId: reopenedProcess.id,
          stage,
          stageLabel: PROCESS_TYPE_LABELS[stage] || stage,
          adminId: adminUser?.id ?? actor?.userId ?? null,
          adminUsername: adminUser?.username ?? null,
          adminName: adminUser?.name ?? 'Administrador',
          reason: cleanReason,
          previousProcessStatus,
          newProcessStatus: 'en_proceso',
          reopenedAt
        })
      }
    });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      stage,
      stageLabel: PROCESS_TYPE_LABELS[stage] || stage,
      process: reopenedProcess,
      auditLogId: auditLog.id,
      reopenedBy: adminUser?.name || 'Administrador',
      reason: cleanReason,
      reopenedAt
    };
  }, TRANSACTION_OPTIONS);
};

export const deleteOrder = async (id: number, actor?: ActorContext) => {
  ensureAdmin(actor);

  return await prisma.$transaction(async (tx) => {
    await tx.technicalSpec.deleteMany({ where: { orderId: id } });
    await tx.colorOrder.deleteMany({ where: { orderId: id } });
    await tx.orderProduct.deleteMany({ where: { orderId: id } });
    await tx.orderOperator.deleteMany({ where: { orderId: id } });
    await tx.processChecklist.deleteMany({ where: { orderId: id } });
    await tx.qualityControl.deleteMany({ where: { orderId: id } });
    await tx.finalInspection.deleteMany({ where: { orderId: id } });
    await tx.consumption.deleteMany({ where: { orderId: id } });
    await tx.stockMovement.deleteMany({ where: { orderId: id } });

    const processes = await tx.productionProcess.findMany({ where: { orderId: id }, select: { id: true } });
    for (const p of processes) {
      await tx.materialLot.deleteMany({ where: { processId: p.id } });
      await tx.processMetricEntry.deleteMany({ where: { processId: p.id } });
      await tx.processScrapEntry.deleteMany({ where: { processId: p.id } });
      await tx.processInkUsage.deleteMany({ where: { processId: p.id } });
      await tx.processTimeLog.deleteMany({ where: { processId: p.id } });

      const print = await tx.processPrinting.findUnique({ where: { processId: p.id }, select: { id: true } });
      if (print) {
        await tx.processPrintingColor.deleteMany({ where: { printingId: print.id } });
        await tx.processPrinting.delete({ where: { id: print.id } });
      }

      await tx.processLamination.deleteMany({ where: { processId: p.id } });

      const ref = await tx.processRefilado.findUnique({ where: { processId: p.id }, select: { id: true } });
      if (ref) {
        await tx.refiladoOutputBobbin.deleteMany({ where: { refiladoId: ref.id } });
        await tx.processRefilado.delete({ where: { id: ref.id } });
      }

      const conf = await tx.processConfeccion.findUnique({ where: { processId: p.id }, select: { id: true } });
      if (conf) {
        await tx.processConfeccionOutput.deleteMany({ where: { confeccionId: conf.id } });
        await tx.processConfeccion.delete({ where: { id: conf.id } });
      }
    }
    await tx.productionProcess.deleteMany({ where: { orderId: id } });

    return await tx.productionOrder.delete({
      where: { id }
    });
  }, TRANSACTION_OPTIONS);
};

export const exportOrdersCSV = async (machineId?: number, month?: string) => {
  const where: any = {};
  const monthRange = buildMonthRange(month);

  if (machineId) {
    where.OR = [
      { machineId },
      { processes: { some: { machineId } } }
    ];
  }

  if (monthRange) {
    where.createdAt = {
      gte: monthRange.start,
      lt: monthRange.end
    };
  }

  const orders = await prisma.productionOrder.findMany({
    where,
    include: {
      client: true,
      product: true,
      technicalSpec: true,
      colorOrders: { orderBy: { sequence: 'asc' } },
      consumptions: { include: { supply: true } },
      machine: true,
      processes: {
        include: {
          machine: true,
          operator: true,
          materialLots: true,
          metricEntries: {
            orderBy: {
              createdAt: 'asc'
            }
          },
          printingData: true,
          laminationData: true,
          refiladoData: { include: { outputBobbins: true } },
          confeccionData: { include: { outputs: true } },
          scrapEntries: {
            orderBy: {
              createdAt: 'asc'
            }
          },
          inkUsages: {
            orderBy: {
              id: 'asc'
            }
          },
          timeLogs: {
            include: {
              operator: true
            },
            orderBy: {
              startTime: 'asc'
            }
          }
        }
      }
    },
    orderBy: { createdAt: 'desc' }
  });

  const header = [
    'Orden N°',
    'Fecha',
    'Estado',
    'Máquina Creación',
    'Operadores de Turno',
    'Cliente Cod.',
    'Cliente Nombre',
    'Producto Elaborado',
    'Material / Sustrato Cod.',
    'Material / Sustrato Nombre',
    'Tipo de Material',
    'Producto Cant. Usada (Kg)',
    'Cant. Planificada',
    'Unidad',
    'Medida Material',
    'Corte',
    'Lámina / Material',
    'Metros Previstos',
    'Tipo Tubo',
    'Pie',
    'Cant. Colores',
    'Tipo Impresión',
    'Impresion - Sentido Salida Admin',
    'Impresion - Diametro Bobina Admin',
    'Impresion - Taca Derecha Admin',
    'Impresion - Taca Izquierda Admin',
    'Impresion - Trabajo Terminado en Refiladora',
    'Códigos Insumos',
    'Cantidades Insumos',
    'Costo Insumos USD',
    'Costo Insumos ARS',
    'Lotes Insumos',
    'Refiladora - Sentido Salida Admin',
    'Refiladora - De Pie Admin',
    'Refiladora - De Cabeza Admin',
    'Refiladora - Taca Derecha Admin',
    'Refiladora - Taca Izquierda Admin',
    'Refiladora - Ancho Espira Admin',
    'Refiladora - Diametro Admin',
    'Refiladora - Metros Admin',
    'Etapa Impresión - Máquina',
    'Etapa Impresión - Operario',
    'Etapa Impresión - Metros',
    'Etapa Impresión - Scrap (Kg)',
    'Etapa Impresión - Lotes',
    'Etapa Impresión - Tintas',
    'Etapa Impresión - Tiempos',
    'Etapa Impresión - Total Horas',
    'Etapa Laminación - Máquina',
    'Etapa Laminación - Operario',
    'Etapa Laminación - Metros',
    'Etapa Laminación - Scrap (Kg)',
    'Etapa Laminación - Lotes',
    'Etapa Laminación - Tiempos',
    'Etapa Laminación - Total Horas',
    'Etapa Refilado - Máquina',
    'Etapa Refilado - Operario',
    'Etapa Refilado - Metros',
    'Etapa Refilado - Kg Producción',
    'Etapa Refilado - Scrap (Kg)',
    'Etapa Refilado - Scrap Detalle',
    'Etapa Refilado - Tiempos',
    'Etapa Refilado - Total Horas',
    'Etapa Refilado - Bobinas Salida',
    'Etapa Refilado - Sentido Salida Cliente',
    'Etapa Refilado - Taca Derecha',
    'Etapa Refilado - Taca Izquierda',
    'Etapa Refilado - De Pie',
    'Etapa Refilado - De Cabeza',
    'Etapa Refilado - Ancho Espira',
    'Etapa Refilado - Diametro Bobinas CMM',
    'Etapa Refilado - Cantidad Bobinas',
    'Etapa Refilado - Nombre Control',
    'Etapa Refilado - Taca Der-Izq',
    'Etapa Refilado - Ancho Espira Salida',
    'Etapa Refilado - Sentido Salida Final',
    'Etapa Refilado - Nombre',
    'Etapa Confeccion - Máquina',
    'Etapa Confeccion - Operario',
    'Etapa Confeccion - Tiempos',
    'Etapa Confeccion - Total Horas',
    'Etapa Confeccion - Kg Producción',
    'Etapa Confeccion - Productos/Bolsas'
  ].join(';');

  const rows = orders.map(o => {
    const pickStageProcess = (stageType: string) =>
      getLatestProcessByType(o.processes, stageType) || o.processes.find((p: any) => p.type === stageType);
    const impresion = pickStageProcess('IMPRESION');
    const laminacion = pickStageProcess('LAMINACION');
    const refilado = pickStageProcess('REFILADO');
    const confeccion = pickStageProcess('CONFECCION');

    const formatLots = (proc: any) => {
      if (!proc?.materialLots || proc.materialLots.length === 0) return '-';
      return proc.materialLots.map((l: any) => `Lote:${l.lotNumber} ${l.totalUsedMeters}kg`).join(', ');
    };

    const formatMetricEntries = (proc: any) => {
      if (!proc?.metricEntries || proc.metricEntries.length === 0) return '-';
      return proc.metricEntries.map((entry: any) => {
        const parts = [
          entry.meters ? `${entry.meters}m` : null,
          entry.scrapKg ? `${entry.scrapKg}kg scrap` : null,
          entry.coilCount ? `${entry.coilCount} bob.` : null,
          entry.description || null
        ].filter(Boolean);
        return parts.join(' / ');
      }).join(' | ');
    };

    const formatInks = (proc: any) => {
      if (!proc?.inkUsages || proc.inkUsages.length === 0) return '-';
      return proc.inkUsages
        .map((ink: any) => `${ink.brand} - ${ink.inkType}: ${ink.quantity} ${ink.unit}`)
        .join(' | ');
    };

    const formatStageLotsAndMetrics = (proc: any) => (
      [formatLots(proc), formatMetricEntries(proc)].filter((value) => value !== '-').join(' | ') || '-'
    );

    const padTime = (value: number) => String(value).padStart(2, '0');
    const formatLogDate = (value: any) => {
      const date = new Date(value);
      if (isNaN(date.getTime())) return '-';
      return `${padTime(date.getUTCDate())}/${padTime(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
    };
    const formatLogTime = (value: any) => {
      const date = new Date(value);
      if (isNaN(date.getTime())) return '-';
      return `${padTime(date.getUTCHours())}:${padTime(date.getUTCMinutes())}`;
    };
    const getDurationMinutes = (log: any) => {
      const start = new Date(log.startTime).getTime();
      const end = new Date(log.endTime).getTime();
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
      return Math.round((end - start) / 60000);
    };
    const formatTimeLogs = (proc: any) => {
      if (!proc?.timeLogs || proc.timeLogs.length === 0) return '-';
      return proc.timeLogs.map((log: any) => {
        const operator = log.operator ? `${log.operator.firstName} ${log.operator.lastName}` : 'Sin operario';
        const duration = (getDurationMinutes(log) / 60).toFixed(2);
        return `${formatLogDate(log.date)} ${formatLogTime(log.startTime)}-${formatLogTime(log.endTime)} ${duration}h ${operator} ${log.description || ''}`.trim();
      }).join(' | ');
    };
    const formatTotalHours = (proc: any) => {
      if (!proc?.timeLogs || proc.timeLogs.length === 0) return '-';
      const minutes = proc.timeLogs.reduce((acc: number, log: any) => acc + getDurationMinutes(log), 0);
      return (minutes / 60).toFixed(2);
    };

    let productoCantidadUsada = 0;
    if (impresion?.materialLots?.length > 0) {
        productoCantidadUsada = impresion.materialLots.reduce((acc: number, l: any) => acc + (l.totalUsedMeters || 0), 0);
    } else if (laminacion?.materialLots?.length > 0) {
        productoCantidadUsada = laminacion.materialLots.reduce((acc: number, l: any) => acc + (l.totalUsedMeters || 0), 0);
    } else if (refilado?.materialLots?.length > 0) {
        productoCantidadUsada = refilado.materialLots.reduce((acc: number, l: any) => acc + (l.totalUsedMeters || 0), 0);
    }

    const consumos = o.consumptions || [];
    const codigosInsumos = consumos.map((c: any) => c.supply?.code || c.supply?.name || '-').join(' / ');
    const cantidadesInsumos = consumos.map((c: any) => `${c.realQty}${c.unit}`).join(' / ');
    const lotesInsumos = consumos.map((c: any) => c.lotNumber ? `${c.supply?.code || c.supply?.name || 'Insumo'}:${c.lotNumber}` : null).filter(Boolean).join(' / ');
    const scrapDetalleRefilado = refilado?.scrapEntries?.length
      ? refilado.scrapEntries.map((entry: any) => `${entry.description || 'Scrap'}:${entry.kg}kg`).join(' / ')
      : '-';
    const bobinasSalidaRefilado = refilado?.refiladoData?.outputBobbins?.length
      ? refilado.refiladoData.outputBobbins.map((bobbin: any) => `${bobbin.label} ${bobbin.productName || '-'} ${bobbin.kg}kg`).join(' / ')
      : '-';
    const bolsasConfeccion = confeccion?.confeccionData?.outputs?.length
      ? confeccion.confeccionData.outputs.map((output: any) => `${output.productName}:${output.bagQty} bolsas`).join(' / ')
      : '-';
    const costoInsumosUsd = consumos.reduce((acc: number, c: any) => {
      const unitPrice = c.unitPrice ?? c.supply?.price;
      const subtotal = c.calculatedCost ?? (unitPrice ? (c.realQty || 0) * unitPrice : 0);
      return acc + (subtotal || 0);
    }, 0);
    const costoInsumosArs = consumos.reduce((acc: number, c: any) => {
      const unitPrice = c.unitPrice ?? c.supply?.price;
      const subtotalUsd = c.calculatedCost ?? (unitPrice ? (c.realQty || 0) * unitPrice : 0);
      const subtotalArs = c.calculatedCostArs ?? (c.exchangeRate && subtotalUsd ? subtotalUsd * c.exchangeRate : 0);
      return acc + (subtotalArs || 0);
    }, 0);

    return [
      o.orderNumber,
      new Intl.DateTimeFormat('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'America/Argentina/Buenos_Aires'
      }).format(o.createdAt),
      o.status,
      o.machine?.name || 'Administración',
      o.operatorsText || '',
      o.client?.code || '',
      o.client?.name || '',
      o.elaboratedProduct || (o as any).products?.map((p: any) => p.elaboratedProduct).filter(Boolean).join(' / ') || '-',
      o.product?.code || '',
      o.product?.name || '',
      (o as any).products?.map((p: any) => p.materialType).filter(Boolean).join(' / ') || o.technicalSpec?.lamina || '-',
      productoCantidadUsada > 0 ? productoCantidadUsada : '-',
      o.plannedQty,
      o.unit,
      o.technicalSpec?.materialMeasure || '',
      o.technicalSpec?.cut || '',
      o.technicalSpec?.lamina || '',
      o.technicalSpec?.meters || '',
      o.technicalSpec?.tube || '',
      o.technicalSpec?.pie || '',
      o.technicalSpec?.colorCount || '',
      o.technicalSpec?.printingType || '',
      o.technicalSpec?.printingExitSense || '-',
      o.technicalSpec?.printingCoilDiameter ?? '-',
      o.technicalSpec?.tacaRight || '-',
      o.technicalSpec?.tacaLeft || '-',
      o.technicalSpec?.printingRefiladoFinished || '-',
      codigosInsumos || '-',
      cantidadesInsumos || '-',
      costoInsumosUsd || '-',
      costoInsumosArs || '-',
      lotesInsumos || '-',
      o.technicalSpec?.refiladoExitSense || '-',
      o.technicalSpec ? (o.technicalSpec.refiladoDePie ? 'Si' : 'No') : '-',
      o.technicalSpec ? (o.technicalSpec.refiladoDeCabeza ? 'Si' : 'No') : '-',
      o.technicalSpec?.refiladoTacaRight || '-',
      o.technicalSpec?.refiladoTacaLeft || '-',
      o.technicalSpec?.refiladoAnchoEspira ?? '-',
      o.technicalSpec?.refiladoCoilDiameter ?? '-',
      o.technicalSpec?.refiladoMeters ?? '-',
      impresion?.machine?.name || '-',
      impresion?.operator ? `${impresion.operator.firstName} ${impresion.operator.lastName}` : '-',
      impresion?.printingData?.processedMeters || '-',
      impresion?.scrapKg ?? '-',
      formatStageLotsAndMetrics(impresion),
      formatInks(impresion),
      formatTimeLogs(impresion),
      formatTotalHours(impresion),
      laminacion?.machine?.name || '-',
      laminacion?.operator ? `${laminacion.operator.firstName} ${laminacion.operator.lastName}` : '-',
      laminacion?.laminationData?.processedMeters || '-',
      laminacion?.scrapKg ?? '-',
      formatStageLotsAndMetrics(laminacion),
      formatTimeLogs(laminacion),
      formatTotalHours(laminacion),
      refilado?.machine?.name || '-',
      refilado?.operator ? `${refilado.operator.firstName} ${refilado.operator.lastName}` : '-',
      refilado?.refiladoData?.processedMeters || '-',
      refilado?.refiladoData?.producedKg ?? '-',
      refilado?.scrapKg ?? '-',
      scrapDetalleRefilado,
      formatTimeLogs(refilado),
      formatTotalHours(refilado),
      bobinasSalidaRefilado,
      refilado?.refiladoData?.exitSense || '-',
      refilado?.refiladoData?.tacaRight || '-',
      refilado?.refiladoData?.tacaLeft || '-',
      refilado?.refiladoData ? (refilado.refiladoData.dePie ? 'Si' : 'No') : '-',
      refilado?.refiladoData ? (refilado.refiladoData.deCabeza ? 'Si' : 'No') : '-',
      refilado?.refiladoData?.anchoEspira ?? '-',
      refilado?.refiladoData?.coilDiameter ?? '-',
      refilado?.refiladoData?.coilCount ?? '-',
      refilado?.refiladoData?.controlName || '-',
      refilado?.refiladoData?.tacaDerIzq || '-',
      refilado?.refiladoData?.finalAnchoEspira ?? '-',
      refilado?.refiladoData?.finalExitSense || '-',
      refilado?.refiladoData?.bobbinCountName || '-',
      confeccion?.machine?.name || '-',
      confeccion?.operator ? `${confeccion.operator.firstName} ${confeccion.operator.lastName}` : '-',
      formatTimeLogs(confeccion),
      formatTotalHours(confeccion),
      confeccion?.confeccionData?.producedKg ?? '-',
      bolsasConfeccion
    ].map(val => `"${val}"`).join(';');
  });

  return [header, ...rows].join('\n');
};

const cleanPalmField = (value: any) => String(value ?? '').replace(/,/g, ' ').replace(/\r?\n/g, ' ').trim();

const formatPalmDate = (dateValue?: Date | string | null) => {
  const date = dateValue ? new Date(dateValue) : new Date();
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
};

const parsePalmQty = (value: any) => {
  if (value === undefined || value === null) return null;
  const normalized = String(value).replace(',', '.').replace(/[^0-9.-]/g, '');
  if (!normalized) return null;
  const parsed = parseFloat(normalized);
  return isNaN(parsed) ? null : parsed;
};

const formatPalmNumber = (value: number) => {
  if (!Number.isFinite(value)) return '0';
  const fixed = Number.isInteger(value) ? value.toString() : value.toFixed(3);
  return fixed.replace(/\.?0+$/, '');
};

const getAlegonExportOrders = async (month?: string) => {
  const where: any = {};
  const monthRange = buildMonthRange(month);

  if (monthRange) {
    where.createdAt = {
      gte: monthRange.start,
      lt: monthRange.end
    };
  }

  return await prisma.productionOrder.findMany({
    where,
    include: {
      client: true,
      product: true,
      products: { include: { product: true } },
      consumptions: { include: { supply: true } },
      result: true
    },
    orderBy: { createdAt: 'asc' }
  });
};

export const exportAlegonFacturaPalm = async (month?: string) => {
  const orders = await getAlegonExportOrders(month);

  return orders.map((order: any) => [
    'NOTP',
    formatPalmDate(order.date || order.createdAt),
    '0',
    cleanPalmField(order.orderNumber),
    cleanPalmField(order.client?.code),
    '0',
    '0',
    '0'
  ].join(',')).join('\n');
};

export const exportAlegonDetallePalm = async (month?: string) => {
  const orders = await getAlegonExportOrders(month);
  const rows: string[] = [];

  for (const order of orders as any[]) {
    const orderNumber = cleanPalmField(order.orderNumber);
    const productLines = order.products?.length
      ? order.products.map((item: any) => ({
          code: item.product?.code,
          qty: parsePalmQty(item.plannedQty)
        }))
      : [{
          code: order.product?.code,
          qty: order.result?.producedQty ? parsePalmQty(order.result.producedQty) : parsePalmQty(order.plannedQty)
        }];

    productLines.forEach((item: any) => {
      if (!item.code || item.qty === null || item.qty === 0) return;
      rows.push([
        'P',
        orderNumber,
        cleanPalmField(item.code),
        formatPalmNumber(Math.abs(item.qty)),
        '0',
        '21',
        '1',
        '0'
      ].join(','));
    });

    order.consumptions?.forEach((consumption: any) => {
      const realQty = parsePalmQty(consumption.realQty);
      const code = consumption.supply?.code;
      if (!code || realQty === null || realQty === 0) return;

      // Consumed supplies decrease stock in Alegon, returns increase it.
      rows.push([
        'P',
        orderNumber,
        cleanPalmField(code),
        formatPalmNumber(-realQty),
        '0',
        '21',
        '1',
        '0'
      ].join(','));
    });
  }

  return rows.join('\n');
};

export const updateOrder = async (id: number, orderData: any, actor?: ActorContext) => {
  ensureAdmin(actor);

  if (isNaN(id) || id <= 0) {
    const err: any = new Error('ID de orden inválido');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const {
    orderNumber, clientId, productId, plannedQty, unit, products,
    deliveryDate, machineIds, operatorIds, operatorsText, technicalSpec, colorOrders,
    classification, workType, elaboratedProduct, hasSample, estimatedBagQty,
    specifications, observations
  } = orderData;

  const hasProductsPayload = Array.isArray(products) && products.length > 0;
  const shouldTouchPrimaryProduct = products !== undefined || productId !== undefined || plannedQty !== undefined;
  const firstProduct = hasProductsPayload ? products[0] : { productId, plannedQty, elaboratedProduct };
  const finalProductId = shouldTouchPrimaryProduct ? parseSafeInt(firstProduct?.productId ?? productId) : undefined;
  const finalPlannedQty = shouldTouchPrimaryProduct ? normalizeQtyText(firstProduct?.plannedQty ?? plannedQty) : undefined;
  const shouldTouchElaboratedProduct = elaboratedProduct !== undefined || (hasProductsPayload && products.some((p: any) => p.elaboratedProduct !== undefined));
  const finalElaboratedProduct = shouldTouchElaboratedProduct
    ? normalizeQtyText(elaboratedProduct ?? firstProduct?.elaboratedProduct)
    : undefined;

  if (finalPlannedQty !== undefined && finalPlannedQty !== null) {
    const parsedQtyNum = parseFloat(String(finalPlannedQty).replace(',', '.'));
    if (isNaN(parsedQtyNum) || !Number.isFinite(parsedQtyNum) || parsedQtyNum <= 0) {
      const err: any = new Error('La cantidad planificada debe ser un número mayor a cero');
      err.status = 400;
      err.statusCode = 400;
      throw err;
    }
  }

  if (hasProductsPayload) {
    for (const prod of products) {
      if (!prod.productId) continue;
      const pQty = parseFloat(String(prod.plannedQty ?? '').replace(',', '.'));
      if (isNaN(pQty) || !Number.isFinite(pQty) || pQty <= 0) {
        const err: any = new Error('La cantidad planificada de cada producto debe ser mayor a cero');
        err.status = 400;
        err.statusCode = 400;
        throw err;
      }
    }
  }

  return await prisma.$transaction(async (tx) => {
    await acquireOrderRowLock(tx, id);

    const existingOrder = await tx.productionOrder.findUnique({ where: { id } });
    if (!existingOrder) {
      const err: any = new Error(`Orden con ID ${id} no encontrada`);
      err.status = 404;
      err.statusCode = 404;
      throw err;
    }

    if (existingOrder.status === 'Finalizadas' || existingOrder.status === 'Entregadas') {
      const err: any = new Error('La orden se encuentra finalizada y bloqueada. Un administrador debe reabrirla para poder editarla.');
      err.status = 400;
      err.statusCode = 400;
      throw err;
    }

    // Validation for stage approvals: Quality status must not be RECHAZADO
    const approvalFieldsMap: Record<string, string> = {
      approvedPrinting: 'IMPRESION',
      approvedLamination: 'LAMINACION',
      approvedRefilado: 'REFILADO',
      approvedConfeccion: 'CONFECCION'
    };

    for (const [field, stageName] of Object.entries(approvalFieldsMap)) {
      if (orderData[field] === true) {
        // Find latest quality control for this stage on this order
        const qualityRecord = await tx.qualityControl.findFirst({
          where: { orderId: id, stage: stageName },
          orderBy: { date: 'desc' }
        });

        if (qualityRecord) {
          let qualityStatus = 'APROBADO';
          try {
            const parsed = JSON.parse(qualityRecord.data);
            qualityStatus = (parsed.status || 'APROBADO').toUpperCase();
          } catch {
            qualityStatus = 'APROBADO';
          }

          if (qualityStatus === 'RECHAZADO') {
            const err: any = new Error(`No se puede aprobar la etapa ${PROCESS_TYPE_LABELS[stageName] || stageName}: el control de calidad se encuentra RECHAZADO.`);
            err.status = 400;
            err.statusCode = 400;
            throw err;
          }
        }
      }
    }

    const dataToUpdate: any = {};
    if (orderNumber !== undefined) dataToUpdate.orderNumber = orderNumber;
    if (clientId !== undefined) dataToUpdate.clientId = parseInt(clientId);
    if (finalProductId !== undefined) dataToUpdate.productId = finalProductId;
    if (finalPlannedQty !== undefined) dataToUpdate.plannedQty = finalPlannedQty;
    if (unit !== undefined) dataToUpdate.unit = unit;
    if (deliveryDate !== undefined && deliveryDate) dataToUpdate.deliveryDate = parseDateOnlyToUTC(deliveryDate);
    if (classification !== undefined) dataToUpdate.classification = classification;
    if (workType !== undefined) dataToUpdate.workType = workType;
    if (finalElaboratedProduct !== undefined) dataToUpdate.elaboratedProduct = finalElaboratedProduct;
    if (hasSample !== undefined) dataToUpdate.hasSample = Boolean(hasSample);
    if (estimatedBagQty !== undefined) dataToUpdate.estimatedBagQty = parseSafeInt(estimatedBagQty);
    if (machineIds !== undefined) dataToUpdate.machineId = (machineIds && machineIds.length > 0) ? parseInt(machineIds[0]) : null;
    if (operatorsText !== undefined) dataToUpdate.operatorsText = operatorsText;
    if (specifications !== undefined) dataToUpdate.specifications = specifications;
    if (observations !== undefined) dataToUpdate.observations = observations;
    if (orderData.approvedPrinting !== undefined) dataToUpdate.approvedPrinting = orderData.approvedPrinting;
    if (orderData.approvedLamination !== undefined) dataToUpdate.approvedLamination = orderData.approvedLamination;
    if (orderData.approvedRefilado !== undefined) dataToUpdate.approvedRefilado = orderData.approvedRefilado;
    if (orderData.approvedConfeccion !== undefined) dataToUpdate.approvedConfeccion = orderData.approvedConfeccion;

      const order = await tx.productionOrder.update({
        where: { id },
        data: dataToUpdate
      });

    if (products && Array.isArray(products)) {
      await tx.orderProduct.deleteMany({ where: { orderId: id } });
      for (const productRow of products) {
        if (!productRow.productId) continue;
        await tx.orderProduct.create({
          data: {
            orderId: id,
            productId: parseInt(productRow.productId),
            plannedQty: String(productRow.plannedQty),
            materialType: productRow.materialType || null,
            elaboratedProduct: normalizeQtyText(productRow.elaboratedProduct ?? finalElaboratedProduct)
          }
        });
      }
    }

    if (technicalSpec) {
      const pieFlag = normalizeStringFlag(technicalSpec.pie);
      const cabezaFlag = normalizeStringFlag(technicalSpec.cabeza);
      const tacaRightFlag = normalizeStringFlag(technicalSpec.tacaRight);
      const tacaLeftFlag = normalizeStringFlag(technicalSpec.tacaLeft);
      const printingExitSense = normalizeQtyText(technicalSpec.printingExitSense);
      const printingRefiladoFinished = normalizePrintingRefiladoFinished(technicalSpec.printingRefiladoFinished);
      const refiladoExitSense = normalizeQtyText(technicalSpec.refiladoExitSense);
      const refiladoDePie =
        technicalSpec.refiladoDePie === true ? true : technicalSpec.refiladoDePie === false ? false : null;
      const refiladoDeCabeza =
        technicalSpec.refiladoDeCabeza === true ? true : technicalSpec.refiladoDeCabeza === false ? false : null;
      const refiladoTacaRight = normalizeStringFlag(technicalSpec.refiladoTacaRight);
      const refiladoTacaLeft = normalizeStringFlag(technicalSpec.refiladoTacaLeft);

      await tx.technicalSpec.upsert({
        where: { orderId: id },
        update: {
          materialMeasure: technicalSpec.materialMeasure || null,
          cut: technicalSpec.cut || null,
          lamina: technicalSpec.lamina || null,
          meters: parseSafeFloat(technicalSpec.meters),
          tube: technicalSpec.tube || null,
          colorCount: parseSafeInt(technicalSpec.colorCount),
          pie: pieFlag,
          designName: technicalSpec.designName || null,
          cabeza: cabezaFlag,
          printingType: technicalSpec.printingType || null,
          printingExitSense,
          printingCoilDiameter: parseSafeFloat(technicalSpec.printingCoilDiameter),
          printingRefiladoFinished,
          tacaRight: tacaRightFlag,
          tacaLeft: tacaLeftFlag,
          clisheAlignment: technicalSpec.clisheAlignment || null,
          techObservations: technicalSpec.techObservations || null,
          refiladoExitSense,
          refiladoDePie,
          refiladoDeCabeza,
          refiladoTacaRight,
          refiladoTacaLeft,
          refiladoAnchoEspira: parseSafeFloat(technicalSpec.refiladoAnchoEspira),
          refiladoCoilDiameter: parseSafeFloat(technicalSpec.refiladoCoilDiameter),
          refiladoMeters: parseSafeFloat(technicalSpec.refiladoMeters),
          laminationStructure: technicalSpec.laminationStructure || null,
          laminationAdhesive: technicalSpec.laminationAdhesive || null,
          laminationReticulant: technicalSpec.laminationReticulant || null,
          laminationDiluent: technicalSpec.laminationDiluent || null,
          laminationViscosity: parseSafeFloat(technicalSpec.laminationViscosity),
          laminationOvenTemp: parseSafeFloat(technicalSpec.laminationOvenTemp),
          laminationCalenderTemp: parseSafeFloat(technicalSpec.laminationCalenderTemp),
          laminationAdhesiveLoad: parseSafeFloat(technicalSpec.laminationAdhesiveLoad),
          laminationObservations: technicalSpec.laminationObservations || null,
        },
        create: {
          orderId: id,
          materialMeasure: technicalSpec.materialMeasure || null,
          cut: technicalSpec.cut || null,
          lamina: technicalSpec.lamina || null,
          meters: parseSafeFloat(technicalSpec.meters),
          tube: technicalSpec.tube || null,
          colorCount: parseSafeInt(technicalSpec.colorCount),
          pie: pieFlag,
          designName: technicalSpec.designName || null,
          cabeza: cabezaFlag,
          printingType: technicalSpec.printingType || null,
          printingExitSense,
          printingCoilDiameter: parseSafeFloat(technicalSpec.printingCoilDiameter),
          printingRefiladoFinished,
          tacaRight: tacaRightFlag,
          tacaLeft: tacaLeftFlag,
          clisheAlignment: technicalSpec.clisheAlignment || null,
          techObservations: technicalSpec.techObservations || null,
          refiladoExitSense,
          refiladoDePie,
          refiladoDeCabeza,
          refiladoTacaRight,
          refiladoTacaLeft,
          refiladoAnchoEspira: parseSafeFloat(technicalSpec.refiladoAnchoEspira),
          refiladoCoilDiameter: parseSafeFloat(technicalSpec.refiladoCoilDiameter),
          refiladoMeters: parseSafeFloat(technicalSpec.refiladoMeters),
          laminationStructure: technicalSpec.laminationStructure || null,
          laminationAdhesive: technicalSpec.laminationAdhesive || null,
          laminationReticulant: technicalSpec.laminationReticulant || null,
          laminationDiluent: technicalSpec.laminationDiluent || null,
          laminationViscosity: parseSafeFloat(technicalSpec.laminationViscosity),
          laminationOvenTemp: parseSafeFloat(technicalSpec.laminationOvenTemp),
          laminationCalenderTemp: parseSafeFloat(technicalSpec.laminationCalenderTemp),
          laminationAdhesiveLoad: parseSafeFloat(technicalSpec.laminationAdhesiveLoad),
          laminationObservations: technicalSpec.laminationObservations || null,
        }
      });
    }

    if (colorOrders && Array.isArray(colorOrders)) {
      await tx.colorOrder.deleteMany({ where: { orderId: id } });
      for (let index = 0; index < colorOrders.length; index++) {
        const color = colorOrders[index];
        await tx.colorOrder.create({
          data: {
            orderId: id,
            sequence: parseSafeInt(color.sequence) || (index + 1),
            colorName: color.colorName ?? '',
            lotNumber: color.lotNumber ?? null,
            formula: color.formula ?? null,
            changesToConsider: color.changesToConsider ?? null,
            supplyId: parseSafeInt(color.supplyId ?? color.insumoId),
          }
        });
      }
    }

    if (machineIds && Array.isArray(machineIds)) {
      // Remove previous planned processes for this order to recreate them
      await tx.productionProcess.deleteMany({
        where: { orderId: id, status: 'Planificada' }
      });
      for (const mId of machineIds) {
        const machine = await tx.machine.findUnique({ where: { id: parseInt(mId) } });
        if (machine) {
          await tx.productionProcess.create({
            data: {
              orderId: id,
              type: machine.type,
              status: 'Planificada',
              machineId: machine.id
            }
          });
        }
      }
    }

    if (operatorIds !== undefined && Array.isArray(operatorIds)) {
      await tx.orderOperator.deleteMany({ where: { orderId: id } });
      for (const opId of operatorIds) {
        const parsedOpId = parseInt(opId);
        if (!isNaN(parsedOpId) && parsedOpId > 0) {
          await tx.orderOperator.create({
            data: {
              orderId: id,
              operatorId: parsedOpId
            }
          });
        }
      }
    }

    return order;
  }, TRANSACTION_OPTIONS);
};

export const changeStatus = async (id: number, newStatus: string, actor?: ActorContext) => {
  ensureAdmin(actor);

  const validStatuses = ['Órdenes por realizar', 'En proceso', 'Finalizadas', 'Entregadas'];
  if (!validStatuses.includes(newStatus)) {
    throw new Error(`Estado inválido: ${newStatus}`);
  }

  const order = await prisma.productionOrder.findUnique({ where: { id } });
  if (!order) throw new Error('Orden no encontrada');

  if (newStatus === 'Entregadas' && order.status !== 'Finalizadas') {
    throw new Error('Solo se puede marcar como Entregada una orden Finalizada');
  }

  return await prisma.$transaction(async (tx) => {
    if (newStatus === 'Entregadas') {
      const orderWithProducts = await tx.productionOrder.findUnique({
        where: { id },
        include: { products: true }
      });

      const fallbackProductId = orderWithProducts?.productId ?? orderWithProducts?.products?.[0]?.productId ?? null;
      const fallbackPlannedQty = orderWithProducts?.plannedQty ?? orderWithProducts?.products?.[0]?.plannedQty ?? null;
      const qtyDelivered = parseSafeFloat(fallbackPlannedQty?.replace(/[^0-9.]/g, '')) || 0;

      if (fallbackProductId && qtyDelivered > 0) {
        await tx.currentStock.upsert({
          where: { productId: fallbackProductId },
          update: {
            stockActual: { decrement: qtyDelivered },
            lastUpdate: new Date(),
            updateSource: `Entrega orden ${order.orderNumber}`
          },
          create: {
            productId: fallbackProductId,
            stockActual: -qtyDelivered,
            itemType: 'PRODUCTO',
            unit: order.unit,
            lastUpdate: new Date(),
            updateSource: `Entrega orden ${order.orderNumber}`
          }
        });

        await tx.stockMovement.create({
          data: {
            type: 'EGRESO',
            itemType: 'PRODUCTO',
            productId: fallbackProductId,
            qty: qtyDelivered,
            unit: order.unit,
            sign: -1,
            orderId: order.id,
            observations: `Producto entregado de orden ${order.orderNumber}`
          }
        });
      }
    }

    return await tx.productionOrder.update({
      where: { id },
      data: { status: newStatus }
    });
  }, TRANSACTION_OPTIONS);
};

// ---- Checklist CRUD ----
export const getChecklists = async (orderId: number) => {
  return await prisma.processChecklist.findMany({
    where: { orderId },
    include: { items: true, operator: true },
    orderBy: { date: 'desc' }
  });
};

export const saveChecklist = async (data: any, actor?: ActorContext) => {
  ensureProductionActor(actor);

  const { orderId, stage, operatorId, items } = data;
  const parsedOrderId = parseInt(orderId);
  if (isNaN(parsedOrderId) || parsedOrderId <= 0) {
    const err: any = new Error('ID de orden inválido');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const order = await prisma.productionOrder.findUnique({
    where: { id: parsedOrderId },
    include: { processes: true }
  });

  if (!order) {
    const err: any = new Error(`Orden con ID ${parsedOrderId} no encontrada`);
    err.status = 404;
    err.statusCode = 404;
    throw err;
  }

  if (order.status === 'Finalizadas' || order.status === 'Entregadas') {
    const err: any = new Error('La orden se encuentra finalizada. Un administrador debe reabrirla para cargar checklists.');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  await validateMachineStageAuthorization(actor, String(stage || '').toUpperCase(), prisma);

  if (normalizeRole(actor?.role) === 'MACHINE' && actor?.machineId) {
    const isAssigned = order.machineId === actor.machineId || (order.processes || []).some((p: any) => p.machineId === actor.machineId);
    if (!isAssigned) {
      const err: any = new Error(`Acceso denegado: la orden #${order.orderNumber} no está asignada a su máquina`);
      err.status = 403;
      err.statusCode = 403;
      throw err;
    }
  }

  let finalOperatorId = operatorId ? parseInt(operatorId) : null;

  if (!finalOperatorId) {
    const existingOrderOperator = await prisma.orderOperator.findFirst({
      where: { orderId: parsedOrderId },
      orderBy: { id: 'asc' }
    });

    if (existingOrderOperator?.operatorId) {
      finalOperatorId = existingOrderOperator.operatorId;
    }
  }

  if (!finalOperatorId) {
    const fallbackOperator = await prisma.operator.findFirst({
      orderBy: { id: 'asc' }
    });

    if (fallbackOperator?.id) {
      finalOperatorId = fallbackOperator.id;
    }
  }

  if (!finalOperatorId) {
    throw new Error('No hay un operador disponible para asociar al checklist');
  }

  const existing = await prisma.processChecklist.findFirst({
    where: { orderId: parsedOrderId, stage }
  });

  if (existing) {
    await prisma.processChecklistItem.deleteMany({ where: { checklistId: existing.id } });
    await prisma.processChecklist.delete({ where: { id: existing.id } });
  }

  return await prisma.processChecklist.create({
    data: {
      orderId: parsedOrderId,
      stage,
      operatorId: finalOperatorId,
      items: {
        create: items.map((item: any) => ({
          time: item.time,
          controlName: item.controlName,
          checked: item.checked || false,
          value: item.value || null
        }))
      }
    },
    include: { items: true }
  });
};

// ---- Quality Control CRUD ----
export const getQualityControls = async (orderId: number) => {
  return await prisma.qualityControl.findMany({
    where: { orderId },
    orderBy: { date: 'desc' }
  });
};

export const saveQualityControl = async (data: any, actor?: ActorContext) => {
  ensureProductionActor(actor);

  const { orderId, stage, controlData } = data;
  const parsedOrderId = parseInt(orderId);
  if (isNaN(parsedOrderId)) {
    const err: any = new Error('ID de orden invalido');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const order = await prisma.productionOrder.findUnique({
    where: { id: parsedOrderId },
    include: { processes: true }
  });

  if (!order) {
    const err: any = new Error('Orden no encontrada');
    err.status = 404;
    err.statusCode = 404;
    throw err;
  }

  if (order.status === 'Finalizadas' || order.status === 'Entregadas') {
    const err: any = new Error('La orden se encuentra finalizada. Un administrador debe reabrirla para cargar controles de calidad.');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  await validateMachineStageAuthorization(actor, String(stage || '').toUpperCase(), prisma);

  if (normalizeRole(actor?.role) === 'MACHINE' && actor?.machineId) {
    const isAssigned = order.machineId === actor.machineId || (order.processes || []).some((p: any) => p.machineId === actor.machineId);
    if (!isAssigned) {
      const err: any = new Error(`Acceso denegado: la orden #${order.orderNumber} no está asignada a su máquina`);
      err.status = 403;
      err.statusCode = 403;
      throw err;
    }
  }

  const existing = await prisma.qualityControl.findFirst({
    where: { orderId: parsedOrderId, stage }
  });

  if (existing) {
    return await prisma.qualityControl.update({
      where: { id: existing.id },
      data: { data: JSON.stringify(controlData), date: new Date() }
    });
  }

  return await prisma.qualityControl.create({
    data: {
      orderId: parsedOrderId,
      stage,
      data: JSON.stringify(controlData)
    }
  });
};

export const getProcessTimeLogs = async (orderId: number, stage?: string) => {
  return await prisma.processTimeLog.findMany({
    where: {
      process: {
        orderId,
        ...(stage ? { type: stage } : {})
      }
    },
    include: {
      operator: true,
      process: {
        include: {
          machine: true
        }
      }
    },
    orderBy: {
      startTime: 'asc'
    }
  });
};

export const saveProcessTimeLog = async (data: any, actor?: ActorContext) => {
  ensureProductionActor(actor);

  const { orderId, stage, operatorId, description, date, startTime, endTime } = data;
  const parsedOrderId = parseInt(orderId);

  if (isNaN(parsedOrderId) || !stage || !startTime || !endTime) {
    const err: any = new Error('Faltan datos obligatorios para registrar tiempos');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const parentOrder = await prisma.productionOrder.findUnique({
    where: { id: parsedOrderId },
    include: { processes: true }
  });
  if (!parentOrder) {
    const err: any = new Error('Orden no encontrada');
    err.status = 404;
    err.statusCode = 404;
    throw err;
  }
  if (parentOrder.status === 'Finalizadas' || parentOrder.status === 'Entregadas') {
    const err: any = new Error('La orden se encuentra finalizada. Un administrador debe reabrirla para registrar tiempos.');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  await validateMachineStageAuthorization(actor, String(stage || '').toUpperCase(), prisma);

  if (normalizeRole(actor?.role) === 'MACHINE' && actor?.machineId) {
    const isAssigned = parentOrder.machineId === actor.machineId || (parentOrder.processes || []).some((p: any) => p.machineId === actor.machineId);
    if (!isAssigned) {
      const err: any = new Error(`Acceso denegado: la orden #${parentOrder.orderNumber} no está asignada a su máquina`);
      err.status = 403;
      err.statusCode = 403;
      throw err;
    }
  }

  const process = await prisma.productionProcess.findFirst({
    where: { orderId: parsedOrderId, type: stage, status: { not: 'Planificada' } },
    orderBy: { id: 'desc' }
  });

  if (!process) {
    const err: any = new Error('Primero debes registrar la etapa antes de cargar tiempos');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const [startHours = '0', startMinutes = '0'] = String(startTime).split(':');
  const [endHours = '0', endMinutes = '0'] = String(endTime).split(':');
  const parsedStartH = parseInt(startHours, 10);
  const parsedStartM = parseInt(startMinutes, 10);
  const parsedEndH = parseInt(endHours, 10);
  const parsedEndM = parseInt(endMinutes, 10);

  if (
    [parsedStartH, parsedStartM, parsedEndH, parsedEndM].some((v) => Number.isNaN(v)) ||
    parsedStartH < 0 || parsedStartH > 23 || parsedEndH < 0 || parsedEndH > 23 ||
    parsedStartM < 0 || parsedStartM > 59 || parsedEndM < 0 || parsedEndM > 59
  ) {
    const err: any = new Error('Formato de hora invalido. Utilice formato 24 horas (HH:mm).');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const baseDate = parseDateOnlyToUTC(date);
  const startDateTime = new Date(baseDate.getTime());
  startDateTime.setUTCHours(parsedStartH, parsedStartM, 0, 0);
  const endDateTime = new Date(baseDate.getTime());
  endDateTime.setUTCHours(parsedEndH, parsedEndM, 0, 0);

  if (endDateTime <= startDateTime) {
    const err: any = new Error('La hora de fin debe ser mayor a la hora de inicio');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  return await prisma.processTimeLog.create({
    data: {
      processId: process.id,
      operatorId: operatorId ? parseInt(operatorId) : null,
      date: baseDate,
      description,
      startTime: startDateTime,
      endTime: endDateTime
    },
    include: {
      operator: true
    }
  });
};

export const getFinalInspections = async (orderId: number) => {
  return await prisma.finalInspection.findMany({
    where: { orderId },
    include: {
      inspectorUser: true
    },
    orderBy: {
      date: 'desc'
    }
  });
};

export const saveFinalInspection = async (data: any, actor?: ActorContext) => {
  ensureAdmin(actor);

  const {
    orderId,
    inspectorName,
    textOk,
    cutOk,
    toneOk,
    materialWidthOk,
    orderNumberOk,
    labelOk,
    receiptOk,
    observations,
    productNameObserved,
    signatureName,
    signedOff
  } = data;

  const parsedOrderId = parseInt(orderId);
  if (isNaN(parsedOrderId)) {
    const err: any = new Error('ID de orden invalido');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const parentOrder = await prisma.productionOrder.findUnique({
    where: { id: parsedOrderId },
    select: { id: true, status: true }
  });
  if (!parentOrder) {
    const err: any = new Error('Orden no encontrada');
    err.status = 404;
    err.statusCode = 404;
    throw err;
  }
  if (parentOrder.status === 'Finalizadas' || parentOrder.status === 'Entregadas') {
    const err: any = new Error('La orden se encuentra finalizada. Un administrador debe reabrirla para registrar inspecciones finales.');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  return await prisma.finalInspection.create({
    data: {
      orderId: parsedOrderId,
      inspectorUserId: actor?.userId || null,
      inspectorName,
      textOk: Boolean(textOk),
      cutOk: Boolean(cutOk),
      toneOk: Boolean(toneOk),
      materialWidthOk: Boolean(materialWidthOk),
      orderNumberOk: Boolean(orderNumberOk),
      labelOk: Boolean(labelOk),
      receiptOk: Boolean(receiptOk),
      observations,
      productNameObserved,
      signatureName,
      signedOff: Boolean(signedOff)
    },
    include: {
      inspectorUser: true
    }
  });
};

export const registerConsumptions = async (orderId: number, data: any, actor?: ActorContext) => {
  ensureProductionActor(actor);

  const numOrderId = parseInt(String(orderId));
  if (isNaN(numOrderId)) {
    const err: any = new Error('ID de orden invalido');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }

  const { type } = data;
  const consumptions = Array.isArray(data?.consumptions) ? data.consumptions : [];
  const postedExchangeRate = parseExchangeRate(data?.exchangeRate);
  const exchangeRateResult = postedExchangeRate
    ? { rate: postedExchangeRate }
    : await getCurrentUsdExchangeRate();
  const exchangeRate = exchangeRateResult.rate;
  const cleanIdempotencyKey = data?.idempotencyKey ? String(data.idempotencyKey).trim() : null;

  return await prisma.$transaction(async (tx) => {
    // Acquire PostgreSQL row-level lock on order to serialize operations
    await acquireOrderRowLock(tx, numOrderId);

    const parentOrder = await tx.productionOrder.findUnique({
      where: { id: numOrderId },
      include: { processes: true }
    });
    if (!parentOrder) {
      const err: any = new Error('Orden no encontrada');
      err.status = 404;
      err.statusCode = 404;
      throw err;
    }
    if (parentOrder.status === 'Finalizadas' || parentOrder.status === 'Entregadas') {
      const err: any = new Error('La orden se encuentra finalizada. Un administrador debe reabrirla para registrar consumos.');
      err.status = 400;
      err.statusCode = 400;
      throw err;
    }

    const stageMapping: Record<string, string> = { PRINTING: 'IMPRESION', LAMINATION: 'LAMINACION', REFILADO: 'REFILADO', CONFECCION: 'CONFECCION' };
    const normalizedStage = stageMapping[String(type).toUpperCase()] || String(type).toUpperCase();

    if (normalizedStage && ['IMPRESION', 'LAMINACION', 'REFILADO', 'CONFECCION'].includes(normalizedStage)) {
      await validateMachineStageAuthorization(actor, normalizedStage, tx);
      if (isStageComplete(parentOrder, normalizedStage)) {
        throw createHttpError(
          `La etapa ${PROCESS_TYPE_LABELS[normalizedStage] || normalizedStage} se encuentra finalizada. Un administrador debe utilizar "Reabrir etapa" para modificar o cargar consumos.`,
          400
        );
      }
    }

    if (normalizeRole(actor?.role) === 'MACHINE' && actor?.machineId) {
      const isAssigned = parentOrder.machineId === actor.machineId || (parentOrder.processes || []).some((p: any) => p.machineId === actor.machineId);
      if (!isAssigned) {
        const err: any = new Error(`Acceso denegado: la orden #${parentOrder.orderNumber} no está asignada a su máquina`);
        err.status = 403;
        err.statusCode = 403;
        throw err;
      }
    }

    const idempotencyScope = `consumption:${numOrderId}`;
    const idempotencyKey = cleanIdempotencyKey ? `consumption:${numOrderId}:${cleanIdempotencyKey}` : null;
    const currentPayloadHash = cleanIdempotencyKey ? computeConsumptionPayloadHash(numOrderId, data) : null;

    if (idempotencyKey && currentPayloadHash) {
      const existingRecord = await getIdempotencyRecord(tx, idempotencyKey);
      if (existingRecord) {
        if (existingRecord.payloadHash === currentPayloadHash) {
          // Idempotent retry: exact same key and payload. Replay identical success response without double deduction
          return {
            success: true,
            message: 'Consumos registrados y stock actualizado',
            idempotencyReplay: true,
            cachedAt: existingRecord.createdAt
          };
        } else {
          // Key reused with different payload: reject with explicit 409 Conflict
          const conflictErr: any = new Error('Conflicto: la clave de idempotencia ya fue utilizada con un payload diferente');
          conflictErr.status = 409;
          conflictErr.statusCode = 409;
          throw conflictErr;
        }
      }
    }

    if (data.realMeters !== undefined) {
      const processTypeMap: Record<string, string> = { PRINTING: 'IMPRESION', LAMINATION: 'LAMINACION', REFILADO: 'REFILADO' };
      const procType = processTypeMap[type] || type;
      const process = await tx.productionProcess.findFirst({
        where: { orderId: numOrderId, type: procType, status: { not: 'Planificada' } },
        orderBy: { id: 'desc' }
      });
      if (process) {
        const meters = parseFloat(data.realMeters) || 0;
        if (procType === 'IMPRESION') {
          await tx.processPrinting.updateMany({
            where: { processId: process.id },
            data: { processedMeters: meters }
          });
        } else if (procType === 'LAMINACION') {
          await tx.processLamination.updateMany({
            where: { processId: process.id },
            data: { processedMeters: meters }
          });
        } else if (procType === 'REFILADO') {
          await tx.processRefilado.updateMany({
            where: { processId: process.id },
            data: { processedMeters: meters }
          });
        }
      }
    }

    // 1. Save general consumptions and deduct stock
    for (const cons of consumptions) {
      if (!cons.supplyId) {
        // Try to find supplyId by name if missing (common for colors)
        if (cons.colorName) {
          const supply = await tx.supply.findFirst({ where: { name: cons.colorName } });
          if (supply) {
            cons.supplyId = supply.id;
          }
        }
      }

      if (!cons.supplyId) {
        continue;
      }

      if (cons.supplyId) {
        const supplyId = parseInt(cons.supplyId);
        if (isNaN(supplyId)) continue;

        const colorOrderId = parseSafeInt(cons.colorId);
        if (colorOrderId) {
          const colorOrder = await tx.colorOrder.findFirst({
            where: { id: colorOrderId, orderId: numOrderId }
          });

          if (colorOrder) {
            await tx.colorOrder.update({
              where: { id: colorOrder.id },
              data: {
                supplyId,
                lotNumber: appendUniqueText(colorOrder.lotNumber, cons.lotNumber)
              }
            });
          }
        }

        const realQty = parseFloat(cons.realQty) || 0;
        const stockQty = realQty;
        const supply = await tx.supply.findUnique({ where: { id: supplyId } });
        const unitPrice = supply?.price ?? null;
        const calculatedCost = unitPrice !== null ? realQty * unitPrice : null;
        const calculatedCostArs = calculatedCost !== null && exchangeRate ? calculatedCost * exchangeRate : null;

        // Upsert Consumption record
        const existingCons = await tx.consumption.findFirst({
          where: { orderId: numOrderId, supplyId }
        });

        if (existingCons) {
          await tx.consumption.update({
            where: { id: existingCons.id },
            data: {
              realQty: (existingCons.realQty || 0) + realQty,
              lotNumber: appendUniqueText(existingCons.lotNumber, cons.lotNumber),
              unitPrice: unitPrice ?? existingCons.unitPrice,
              calculatedCost: calculatedCost !== null ? (existingCons.calculatedCost || 0) + calculatedCost : existingCons.calculatedCost,
              exchangeRate: exchangeRate ?? existingCons.exchangeRate,
              calculatedCostArs: calculatedCostArs !== null ? (existingCons.calculatedCostArs || 0) + calculatedCostArs : existingCons.calculatedCostArs,
              observations: cons.loads ? `Cargas: ${cons.loads} | Sobrante: ${cons.endValue}` : undefined
            }
          });
        } else {
          await tx.consumption.create({
            data: {
              orderId: numOrderId,
              supplyId,
              lotNumber: cons.lotNumber || null,
              plannedQty: cons.plannedQty ? parseFloat(cons.plannedQty) : 0,
              realQty,
              unit: cons.unit || 'kg',
              type: type,
              unitPrice,
              calculatedCost,
              exchangeRate,
              calculatedCostArs,
              observations: cons.loads ? `Cargas: ${cons.loads} | Sobrante: ${cons.endValue}` : undefined
            }
          });
        }

        // Deduct from Stock
        const currentStock = await tx.currentStock.findUnique({
          where: { supplyId }
        });

        if (currentStock && stockQty !== 0) {
          const isReturn = stockQty < 0;

          await tx.currentStock.update({
            where: { id: currentStock.id },
            data: {
              stockActual: currentStock.stockActual - stockQty,
              lastUpdate: new Date(),
              updateSource: `${isReturn ? 'Devolucion' : 'Consumo'} Orden #${numOrderId}`
            }
          });

          // Create StockMovement
          await tx.stockMovement.create({
            data: {
              type: isReturn ? 'Devolucion Produccion' : 'Consumo Produccion',
              source: `Orden #${numOrderId}`,
              orderId: numOrderId,
              itemType: 'INSUMO',
              supplyId,
              qty: Math.abs(stockQty),
              unit: cons.unit || 'kg',
              sign: isReturn ? 1 : -1,
              observations: isReturn
                ? `Sobrante devuelto por operarios de ${type}`
                : `Consumo reportado por operarios de ${type}`,
              pendingExport: true,
              exported: false
            }
          });
        }
      }
    }

    const responseData = { success: true, message: 'Consumos registrados y stock actualizado' };

    if (idempotencyKey && currentPayloadHash) {
      await saveIdempotencyRecord(
        tx,
        idempotencyKey,
        idempotencyScope,
        currentPayloadHash,
        responseData
      );
    }

    return responseData;
  }, TRANSACTION_OPTIONS);
};
