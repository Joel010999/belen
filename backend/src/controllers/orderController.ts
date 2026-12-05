import { Request, Response } from 'express';
import * as orderService from '../services/orderService';

const getActor = (req: Request) => ({
  userId: req.headers['x-user-id'] ? parseInt(req.headers['x-user-id'] as string, 10) : undefined,
  role: typeof req.headers['x-user-role'] === 'string' ? req.headers['x-user-role'] : undefined,
  machineId: req.headers['x-machine-id'] ? parseInt(req.headers['x-machine-id'] as string, 10) : undefined
});

export const createOrder = async (req: Request, res: Response) => {
  try {
    const order = await orderService.createOrder(req.body, getActor(req));
    res.status(201).json(order);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const updateOrder = async (req: Request, res: Response) => {
  try {
    const order = await orderService.updateOrder(parseInt(req.params.id as string), req.body, getActor(req));
    res.json(order);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const getAllOrders = async (req: Request, res: Response) => {
  try {
    const machineId = req.headers['x-machine-id'] ? parseInt(req.headers['x-machine-id'] as string) : undefined;
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const orders = await orderService.getAllOrders(machineId, month);
    res.json(orders);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getOrderById = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    if (isNaN(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de orden inválido' });
    }
    const order = await orderService.getOrderById(id, getActor(req));
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json(order);
  } catch (error: any) {
    const status = error.status || error.statusCode || 500;
    res.status(status).json({ error: error.message });
  }
};

export const createProcess = async (req: Request, res: Response) => {
  try {
    const process = await orderService.createProcess(req.body, getActor(req));
    res.status(201).json(process);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const updateStageAction = async (req: Request, res: Response) => {
  try {
    const orderId = parseInt(req.params.id as string);
    const process = await orderService.updateStageAction(orderId, req.body, getActor(req));
    res.json(process);
  } catch (error: any) {
    const status = error.status || error.statusCode || (error.message?.includes('Conflicto') ? 409 : 400);
    res.status(status).json({ error: error.message });
  }
};

export const getDashboardStats = async (req: Request, res: Response) => {
  try {
    const machineId = req.headers['x-machine-id'] ? parseInt(req.headers['x-machine-id'] as string) : undefined;
    const stats = await orderService.getDashboardStats(machineId);
    res.json(stats);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getCostStats = async (req: Request, res: Response) => {
  try {
    const stats = await orderService.getCostStats();
    res.json(stats);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const finalizeOrder = async (req: Request, res: Response) => {
  try {
    const order = await orderService.finalizeOrder(parseInt(req.params.id as string), getActor(req));
    res.json(order);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const reopenFinishedOrder = async (req: Request, res: Response) => {
  try {
    const order = await orderService.reopenFinishedOrder(
      parseInt(req.params.id as string),
      req.body?.reason,
      getActor(req)
    );
    res.json(order);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const reopenStage = async (req: Request, res: Response) => {
  try {
    const result = await orderService.reopenStage(
      parseInt(req.params.id as string),
      String(req.params.stage || ''),
      req.body?.reason,
      getActor(req)
    );
    res.json(result);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const deleteOrder = async (req: Request, res: Response) => {
  try {
    await orderService.deleteOrder(parseInt(req.params.id as string), getActor(req));
    res.status(204).send();
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const exportOrdersCSV = async (req: Request, res: Response) => {
  try {
    const machineId = req.headers['x-machine-id'] ? parseInt(req.headers['x-machine-id'] as string) : undefined;
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const csv = await orderService.exportOrdersCSV(machineId, month);
    // Prepend UTF-8 BOM for Excel
    const bom = Buffer.from('\uFEFF', 'utf-8');
    const content = Buffer.concat([bom, Buffer.from(csv, 'utf-8')]);
    
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=ordenes_silcar.csv');
    res.send(content);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const exportAlegonFacturaPalm = async (req: Request, res: Response) => {
  try {
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const content = await orderService.exportAlegonFacturaPalm(month);

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=Factura_palm.txt');
    res.send(content);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const exportAlegonDetallePalm = async (req: Request, res: Response) => {
  try {
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const content = await orderService.exportAlegonDetallePalm(month);

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=Detalle_palm.txt');
    res.send(content);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const changeStatus = async (req: Request, res: Response) => {
  try {
    const order = await orderService.changeStatus(parseInt(req.params.id as string), req.body.status, getActor(req));
    res.json(order);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const getChecklists = async (req: Request, res: Response) => {
  try {
    const checklists = await orderService.getChecklists(parseInt(req.params.orderId as string));
    res.json(checklists);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const saveChecklist = async (req: Request, res: Response) => {
  try {
    const orderId = parseInt(req.params.orderId as string);
    if (isNaN(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'ID de orden inválido' });
    }
    const checklist = await orderService.saveChecklist({
      ...req.body,
      orderId
    }, getActor(req));
    res.status(201).json(checklist);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const getQualityControls = async (req: Request, res: Response) => {
  try {
    const controls = await orderService.getQualityControls(parseInt(req.params.orderId as string));
    res.json(controls);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const saveQualityControl = async (req: Request, res: Response) => {
  try {
    const control = await orderService.saveQualityControl({
      ...req.body,
      orderId: parseInt(req.params.orderId as string)
    }, getActor(req));
    res.status(201).json(control);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const getProcessTimeLogs = async (req: Request, res: Response) => {
  try {
    const stage = typeof req.query.stage === 'string' ? req.query.stage : undefined;
    const logs = await orderService.getProcessTimeLogs(parseInt(req.params.orderId as string), stage);
    res.json(logs);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const saveProcessTimeLog = async (req: Request, res: Response) => {
  try {
    const orderId = parseInt(req.params.orderId as string);
    if (isNaN(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'ID de orden inválido' });
    }
    const log = await orderService.saveProcessTimeLog({
      ...req.body,
      orderId
    }, getActor(req));
    res.status(201).json(log);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const getFinalInspections = async (req: Request, res: Response) => {
  try {
    const inspections = await orderService.getFinalInspections(parseInt(req.params.orderId as string));
    res.json(inspections);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const saveFinalInspection = async (req: Request, res: Response) => {
  try {
    const inspection = await orderService.saveFinalInspection({
      ...req.body,
      orderId: parseInt(req.params.orderId as string)
    }, getActor(req));
    res.status(201).json(inspection);
  } catch (error: any) {
    const status = error.status || error.statusCode || 400;
    res.status(status).json({ error: error.message });
  }
};

export const registerConsumptions = async (req: Request, res: Response) => {
  try {
    const orderId = parseInt(req.params.id as string);
    if (isNaN(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'ID de orden inválido' });
    }
    const idempotencyKey = (req.headers['idempotency-key'] as string) || req.body?.idempotencyKey;
    const result = await orderService.registerConsumptions(orderId, {
      ...req.body,
      idempotencyKey
    }, getActor(req));
    res.status(200).json(result);
  } catch (error: any) {
    const status = error.status || error.statusCode || (error.message?.includes('Conflicto') || error.message?.includes('idempotencia') ? 409 : 400);
    res.status(status).json({ error: error.message });
  }
};
