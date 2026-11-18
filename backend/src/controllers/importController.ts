import { Request, Response } from 'express';
import { importClients, importProducts, importStock } from '../services/importService';

export const uploadCSV = async (req: Request, res: Response) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const { type, userId } = req.body;

    const parsedUserId = userId !== undefined && userId !== null ? parseInt(String(userId)) : NaN;
    const authUserId = (req as any).user?.userId ? parseInt(String((req as any).user.userId)) : NaN;
    const finalUserId = !isNaN(parsedUserId) && parsedUserId > 0
      ? parsedUserId
      : (!isNaN(authUserId) && authUserId > 0 ? authUserId : 1);

    let result;
    if (type === 'CLIENTE') {
      result = await importClients(req.file.path, finalUserId);
    } else if (type === 'PRODUCTO' || type === 'INSUMO') {
      result = await importProducts(req.file.path, finalUserId);
    } else if (type === 'STOCK') {
      result = await importStock(req.file.path, finalUserId);
    } else {
      return res.status(400).json({ error: 'Entity type not supported yet' });
    }

    res.json(result);
  } catch (error: any) {
    const status = error.status || error.statusCode || 500;
    res.status(status).json({ error: error.message });
  }
};
