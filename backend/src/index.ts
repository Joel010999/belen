import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import prisma from './lib/prisma';
import importRoutes from './routes/importRoutes';
import orderRoutes from './routes/orderRoutes';
import authRoutes from './routes/authRoutes';
import exportRoutes from './routes/exportRoutes';
import clientSheetRoutes from './routes/clientSheetRoutes';
import { getCurrentUsdExchangeRate, saveManualUsdExchangeRate } from './services/exchangeRateService';
import { ensureAllUsersHaveBadgeColors } from './services/userColorService';
import { authenticateToken, requireRoles } from './middleware/authMiddleware';
import { sanitizeAuditDetailsString } from './utils/sanitizeUtils';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../.env.local'), override: true });
dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), override: true });
dotenv.config({ path: path.resolve(process.cwd(), 'backend/.env.local'), override: true });
dotenv.config();

const app = express();


const port = process.env.PORT || 3001;

// Configuración de CORS: En producción limita estrictamente a CORS_ORIGIN
const allowedCorsOrigin = process.env.CORS_ORIGIN;
app.use(cors({
  origin: process.env.NODE_ENV === 'production' && allowedCorsOrigin
    ? allowedCorsOrigin.split(',').map(o => o.trim())
    : true,
  credentials: true
}));

app.use(express.json());

// Health check seguro: no expone credenciales, hosts ni detalles de base de datos
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'silcar-backend', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/import', importRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/client-sheets', clientSheetRoutes);

// Master Data Routes (Authenticated users can read basic client list)
app.get('/api/clients', authenticateToken, async (req, res) => res.json(await prisma.client.findMany()));

// Ficha Tecnica por Cliente (Persistencia mediante SystemSetting aislada)
app.get('/api/clients/:id/technical-sheet', authenticateToken, async (req, res) => {
  const clientId = parseInt(String(req.params.id));
  if (isNaN(clientId) || clientId <= 0) return res.status(400).json({ error: 'ID de cliente inválido' });
  try {
    const client = await prisma.client.findUnique({ where: { id: clientId } });
    if (!client) return res.status(404).json({ error: `Cliente con ID ${clientId} no encontrado` });

    const key = `client_technical_sheet_${clientId}`;
    const setting = await prisma.systemSetting.findUnique({ where: { key } });
    if (!setting) {
      return res.json({ clientId, content: '', updatedAt: null });
    }
    const parsed = JSON.parse(setting.value);
    res.json({ clientId, content: parsed.content || '', updatedAt: setting.updatedAt });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/clients/:id/technical-sheet', authenticateToken, requireRoles('ADMIN'), async (req, res) => {
  const clientId = parseInt(String(req.params.id));
  if (isNaN(clientId) || clientId <= 0) return res.status(400).json({ error: 'ID de cliente inválido' });
  const { content } = req.body;
  try {
    const client = await prisma.client.findUnique({ where: { id: clientId } });
    if (!client) return res.status(404).json({ error: `Cliente con ID ${clientId} no encontrado` });

    const key = `client_technical_sheet_${clientId}`;
    const setting = await prisma.systemSetting.upsert({
      where: { key },
      update: { value: JSON.stringify({ content: String(content || '') }) },
      create: { key, value: JSON.stringify({ content: String(content || '') }) }
    });
    res.json({ clientId, content: String(content || ''), updatedAt: setting.updatedAt });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});
app.get('/api/products', authenticateToken, requireRoles('ADMIN', 'MACHINE', 'VENDEDOR'), async (req, res) => res.json(await prisma.product.findMany({ include: { stock: true } })));
app.get('/api/machines', authenticateToken, requireRoles('ADMIN', 'MACHINE', 'VENDEDOR'), async (req, res) => res.json(await prisma.machine.findMany()));
app.get('/api/operators', authenticateToken, requireRoles('ADMIN', 'MACHINE', 'VENDEDOR', 'ENCARGADO_PLANTA'), async (req, res) => {
  try {
    const operators = await prisma.operator.findMany({
      orderBy: [{ active: 'desc' }, { lastName: 'asc' }, { firstName: 'asc' }]
    });
    res.json(operators);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/operators', authenticateToken, requireRoles('ADMIN'), async (req, res) => {
  try {
    const { legajo, firstName, lastName, role, active } = req.body;
    if (!firstName?.trim() || !lastName?.trim()) {
      return res.status(400).json({ error: 'Nombre y apellido son requeridos' });
    }
    const cleanLegajo = legajo?.trim() || `OP-${Date.now().toString().slice(-4)}`;
    const operator = await prisma.operator.create({
      data: {
        legajo: cleanLegajo,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        role: role?.trim() || 'PLANTA',
        active: active !== undefined ? Boolean(active) : true
      }
    });
    res.status(201).json(operator);
  } catch (e: any) {
    if (e.code === 'P2002') {
      return res.status(400).json({ error: 'Ya existe un operario con ese legajo' });
    }
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/operators/:id', authenticateToken, requireRoles('ADMIN'), async (req, res) => {
  try {
    const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);
    const { legajo, firstName, lastName, role, active } = req.body;
    const dataToUpdate: any = {};
    if (legajo !== undefined) dataToUpdate.legajo = legajo.trim();
    if (firstName !== undefined) dataToUpdate.firstName = firstName.trim();
    if (lastName !== undefined) dataToUpdate.lastName = lastName.trim();
    if (role !== undefined) dataToUpdate.role = role.trim();
    if (active !== undefined) dataToUpdate.active = Boolean(active);

    const operator = await prisma.operator.update({
      where: { id },
      data: dataToUpdate
    });
    res.json(operator);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});
app.get('/api/supplies', authenticateToken, requireRoles('ADMIN', 'MACHINE', 'VENDEDOR'), async (req, res) => res.json(await prisma.supply.findMany({ include: { stock: true } })));

app.get('/api/exchange-rate/usd-official', authenticateToken, async (req, res) => {
  try {
    const forceSync = req.query.sync === 'true' || req.query.force === 'true';
    if (forceSync) {
      const { fetchOfficialUsdRate } = await import('./services/exchangeRateService');
      res.json(await fetchOfficialUsdRate());
    } else {
      res.json(await getCurrentUsdExchangeRate());
    }
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/exchange-rate/usd-official', authenticateToken, requireRoles('ADMIN'), async (req, res) => {
  try {
    res.json(await saveManualUsdExchangeRate(req.body?.rate));
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/stock/config', authenticateToken, requireRoles('ADMIN'), async (req, res) => {
  const { productId, supplyId, itemType, unit, minStock } = req.body;
  try {
    const rawMin = String(minStock ?? '').trim().replace(',', '.');
    if (rawMin === '') {
      return res.status(400).json({ error: 'El stock mínimo es obligatorio' });
    }
    const parsedMinStock = parseFloat(rawMin);
    if (!Number.isFinite(parsedMinStock) || parsedMinStock < 0) {
      return res.status(400).json({ error: 'El stock mínimo debe ser un número finito mayor o igual a cero' });
    }

    const pId = productId !== undefined && productId !== null && String(productId).trim() !== '' ? parseInt(String(productId)) : null;
    const sId = supplyId !== undefined && supplyId !== null && String(supplyId).trim() !== '' ? parseInt(String(supplyId)) : null;

    if (!pId && !sId) {
      return res.status(400).json({ error: 'Debe especificar un productId o supplyId válido' });
    }

    if (pId) {
      if (isNaN(pId)) return res.status(400).json({ error: 'productId inválido' });
      const product = await prisma.product.findUnique({ where: { id: pId } });
      if (!product) return res.status(404).json({ error: `Producto con ID ${pId} no encontrado` });
    }

    if (sId) {
      if (isNaN(sId)) return res.status(400).json({ error: 'supplyId inválido' });
      const supply = await prisma.supply.findUnique({ where: { id: sId } });
      if (!supply) return res.status(404).json({ error: `Insumo con ID ${sId} no encontrado` });
    }

    const updated = await prisma.currentStock.upsert({
      where: pId ? { productId: pId } : { supplyId: sId! },
      update: { minStock: parsedMinStock },
      create: {
        productId: pId,
        supplyId: sId,
        itemType: itemType || (pId ? 'PRODUCTO' : 'INSUMO'),
        unit: unit || (pId ? 'UN' : 'KG'),
        minStock: parsedMinStock,
        stockActual: 0
      }
    });
    res.json(updated);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/stock/price', authenticateToken, requireRoles('ADMIN'), async (req, res) => {
  const { productId, supplyId, price } = req.body;
  try {
    let parsedPrice: number | null = null;
    if (price !== '' && price !== null && price !== undefined) {
      const normalized = String(price).trim().replace(',', '.');
      if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
        return res.status(400).json({ error: 'El precio debe ser un número válido' });
      }
      parsedPrice = Number(normalized);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({ error: 'El precio debe ser cero o mayor' });
      }
    }

    if (productId) {
      const pId = parseInt(String(productId));
      if (isNaN(pId)) return res.status(400).json({ error: 'productId inválido' });
      const product = await prisma.product.findUnique({ where: { id: pId } });
      if (!product) return res.status(404).json({ error: `Producto con ID ${pId} no encontrado` });
      return res.json(await prisma.product.update({
        where: { id: pId },
        data: { price: parsedPrice }
      }));
    }

    if (supplyId) {
      const sId = parseInt(String(supplyId));
      if (isNaN(sId)) return res.status(400).json({ error: 'supplyId inválido' });
      const supply = await prisma.supply.findUnique({ where: { id: sId } });
      if (!supply) return res.status(404).json({ error: `Insumo con ID ${sId} no encontrado` });
      return res.json(await prisma.supply.update({
        where: { id: sId },
        data: { price: parsedPrice }
      }));
    }

    res.status(400).json({ error: 'Debe indicar producto o insumo' });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/audit', authenticateToken, requireRoles('ADMIN', 'ENCARGADO_PLANTA'), async (req: any, res) => {
  try {
    const isEncargado = (req.user?.role || '').toUpperCase() === 'ENCARGADO_PLANTA';
    const where = isEncargado ? { entity: { in: ['ClientSheet', 'ClientSheetBody'] } } : {};
    const logs = await prisma.systemAuditLog.findMany({
      where,
      orderBy: { date: 'desc' },
      take: 1000 // limit to last 1000 for performance
    });
    const sanitizedLogs = logs.map(l => ({
      ...l,
      details: sanitizeAuditDetailsString(l.details)
    }));
    res.json(sanitizedLogs);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/audit/export', authenticateToken, requireRoles('ADMIN'), async (req, res) => {
  try {
    const logs = await prisma.systemAuditLog.findMany({
      orderBy: { date: 'desc' }
    });

    const formatAuditDateAR = (date: Date) => {
      try {
        return new Intl.DateTimeFormat('es-AR', {
          timeZone: 'America/Argentina/Buenos_Aires',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        }).format(date).replace(',', '');
      } catch {
        return date.toISOString();
      }
    };

    const header = 'Fecha;Accion;Entidad;Usuario ID;Detalles\n';
    const rows = logs.map(l => {
      const dateStr = formatAuditDateAR(l.date);
      const sanitized = sanitizeAuditDetailsString(l.details);
      const detailsStr = sanitized ? sanitized.replace(/;/g, ',').replace(/\n/g, ' ') : '';
      return `${dateStr};${l.action};${l.entity};${l.userId || l.userStr || 'Sistema'};${detailsStr}`;
    }).join('\n');

    const bom = Buffer.from('\uFEFF', 'utf-8');
    const content = Buffer.concat([bom, Buffer.from(header + rows, 'utf-8')]);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=auditoria_silcar.csv');
    res.send(content);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/audit', authenticateToken, requireRoles('ADMIN'), async (req, res) => {
  try {
    await prisma.systemAuditLog.deleteMany({});
    res.json({ message: 'Historial de auditoría vaciado' });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});
app.listen(port, () => {
  console.log(`Silcar Backend running on port ${port}`);
  ensureAllUsersHaveBadgeColors().catch((err) => {
    console.warn('Could not sync user badge colors on startup:', err);
  });
});

export { prisma };
