import fs from 'fs';
import csv from 'csv-parser';
import { prisma } from '../index';

// Configuración de códigos específicos para clasificación
// Estos códigos de 6 dígitos determinan si un artículo es Insumo o Material
const INSUMO_CODES = ['013434', '002001']; 
const MATERIAL_CODES = ['021434']; 

const parseImportedPrice = (value?: string) => {
  const normalized = value?.trim().replace(',', '.');
  if (!normalized) return null;
  const parsed = parseFloat(normalized);
  return isNaN(parsed) ? null : parsed;
};

export const importClients = async (filePath: string, userId: number) => {
  const finalUserId = Number.isFinite(userId) && userId > 0 ? userId : 1;
  const results: any[] = [];
  let read = 0, inserted = 0, updated = 0, errors = 0;
  let errorLog = "";

  return new Promise((resolve, reject) => {
    fs.createReadStream(filePath)
      .pipe(csv({ separator: ';', headers: ['code', 'name', 'address', 'cuit', 'col4', 'col5', 'typeIndicator', 'zip'] }))
      .on('data', (data) => results.push(data))
      .on('error', (err) => reject(err))
      .on('end', async () => {
        try {
          read = results.length;
          if (read === 0) {
            const emptyErr: any = new Error('El archivo CSV de clientes está vacío');
            emptyErr.status = 400;
            return reject(emptyErr);
          }

          for (const row of results) {
            try {
              const code = row.code?.trim();
              const name = row.name?.trim();
              if (!code || !name) continue;

              const existing = await prisma.client.findUnique({ where: { code } });
              if (existing) {
                await prisma.client.update({
                  where: { code },
                  data: { name }
                });
                updated++;
              } else {
                await prisma.client.create({
                  data: { code, name }
                });
                inserted++;
              }
            } catch (err: any) {
              errors++;
              errorLog += `Error en fila ${row.code}: ${err.message}\n`;
            }
          }

          const log = await prisma.importLog.create({
            data: {
              userId: finalUserId,
              entityType: 'CLIENTE',
              fileName: filePath.split('/').pop()?.split('\\').pop() || 'unknown',
              readCount: read,
              insertedCount: inserted,
              updatedCount: updated,
              errorCount: errors,
              errorLog,
              status: errors > 0 ? 'CON_ERRORES' : 'EXITOSO'
            }
          });

          resolve(log);
        } catch (err) {
          reject(err);
        }
      });
  });
};

export const importProducts = async (filePath: string, userId: number) => {
  const finalUserId = Number.isFinite(userId) && userId > 0 ? userId : 1;
  const results: any[] = [];
  let read = 0, inserted = 0, updated = 0, errors = 0;
  let errorLog = "";

  return new Promise((resolve, reject) => {
    fs.createReadStream(filePath)
      .pipe(csv({ separator: ';', headers: ['code', 'name', 'costUSD', 'costARS', 'unit', 'col5', 'col6', 'rawPrice'] }))
      .on('data', (data) => results.push(data))
      .on('error', (err) => reject(err))
      .on('end', async () => {
        try {
          read = results.length;
          if (read === 0) {
            const emptyErr: any = new Error('El archivo CSV de productos está vacío');
            emptyErr.status = 400;
            return reject(emptyErr);
          }

          for (const row of results) {
            try {
              const code = row.code?.trim();
              const name = row.name?.trim();
              const unit = row.unit?.trim() || 'KG';
              const parsedPrice = parseImportedPrice(row.rawPrice ?? row.costUSD);
              if (!code || !name) continue;

              const isSpecialInsumo = INSUMO_CODES.includes(code);
              const isSpecialMaterial = MATERIAL_CODES.includes(code);

              if (isSpecialInsumo || isSpecialMaterial) {
                const type = isSpecialMaterial ? 'MATERIAL' : 'INSUMO';
                const existing = await prisma.supply.findUnique({ where: { code } });
                if (existing) {
                  await prisma.supply.update({
                    where: { code },
                    data: {
                      name,
                      type,
                      unit,
                      ...(parsedPrice !== null ? { price: parsedPrice } : {})
                    }
                  });
                  updated++;
                } else {
                  await prisma.supply.create({
                    data: {
                      code,
                      name,
                      type,
                      unit,
                      price: parsedPrice
                    }
                  });
                  inserted++;
                }
              } else {
                const existing = await prisma.product.findUnique({ where: { code } });
                if (existing) {
                  await prisma.product.update({
                    where: { code },
                    data: {
                      name,
                      unit,
                      ...(parsedPrice !== null ? { price: parsedPrice } : {})
                    }
                  });
                  updated++;
                } else {
                  await prisma.product.create({
                    data: {
                      code,
                      name,
                      unit,
                      price: parsedPrice
                    }
                  });
                  inserted++;
                }
              }
            } catch (err: any) {
              errors++;
              errorLog += `Error en fila ${row.code}: ${err.message}\n`;
            }
          }

          const log = await prisma.importLog.create({
            data: {
              userId: finalUserId,
              entityType: 'PRODUCTO',
              fileName: filePath.split('/').pop()?.split('\\').pop() || 'unknown',
              readCount: read,
              insertedCount: inserted,
              updatedCount: updated,
              errorCount: errors,
              errorLog,
              status: errors > 0 ? 'CON_ERRORES' : 'EXITOSO'
            }
          });

          resolve(log);
        } catch (err) {
          reject(err);
        }
      });
  });
};

export const importStock = async (filePath: string, userId: number) => {
  const finalUserId = Number.isFinite(userId) && userId > 0 ? userId : 1;
  const results: any[] = [];
  let read = 0, inserted = 0, autoCreated = 0, errors = 0;
  let errorLog = "";

  return new Promise((resolve, reject) => {
    fs.createReadStream(filePath)
      .pipe(csv({ separator: ';', headers: ['deposito', 'code', 'stock'] }))
      .on('data', (data) => results.push(data))
      .on('error', (err) => reject(err))
      .on('end', async () => {
        try {
          read = results.length;
          if (read === 0) {
            const emptyErr: any = new Error('El archivo CSV de stock está vacío o no contiene filas');
            emptyErr.status = 400;
            return reject(emptyErr);
          }

          // Pre-validate rows before touching ANY database stock
          const validRows: Array<{ code: string; stockActual: number }> = [];
          for (let i = 0; i < results.length; i++) {
            const row = results[i];
            const code = row.code?.trim();
            const stockRaw = row.stock?.trim();
            // Skip header row if present in data
            if (code && (code.toLowerCase() === 'code' || code.toLowerCase() === 'codigo' || code.toLowerCase() === 'artículo')) {
              continue;
            }
            if (!code) continue;

            const stockActual = parseFloat(stockRaw?.replace(',', '.') || '0');
            if (isNaN(stockActual) || stockActual < 0) {
              errors++;
              errorLog += `Fila ${i + 1}: Stock numérico inválido "${stockRaw}" para código ${code}\n`;
              continue;
            }
            validRows.push({ code, stockActual });
          }

          if (validRows.length === 0) {
            const noValidErr: any = new Error('El archivo CSV no contiene registros de stock válidos para importar');
            noValidErr.status = 400;
            return reject(noValidErr);
          }

          // Execute database modifications atomically inside a transaction
          await prisma.$transaction(async (tx: any) => {
            // Only now reset stock to 0 as part of the atomic ERP import
            await tx.currentStock.updateMany({ data: { stockActual: 0 } });

            for (const row of validRows) {
              const { code, stockActual } = row;
              let product = await tx.product.findUnique({ where: { code } });
              if (product) {
                await tx.currentStock.upsert({
                  where: { productId: product.id },
                  update: { stockActual, lastUpdate: new Date() },
                  create: { productId: product.id, stockActual, itemType: 'PRODUCTO', unit: product.unit }
                });
                inserted++;
              } else {
                const supply = await tx.supply.findUnique({ where: { code } });
                if (supply) {
                  await tx.currentStock.upsert({
                    where: { supplyId: supply.id },
                    update: { stockActual, lastUpdate: new Date() },
                    create: { supplyId: supply.id, stockActual, itemType: 'INSUMO', unit: supply.unit }
                  });
                  inserted++;
                } else {
                  product = await tx.product.create({
                    data: { code, name: `Producto ${code}`, unit: 'UN' }
                  });
                  await tx.currentStock.create({
                    data: { productId: product.id, stockActual, itemType: 'PRODUCTO', unit: 'UN' }
                  });
                  autoCreated++;
                  inserted++;
                }
              }
            }
          });

          if (autoCreated > 0) {
            errorLog = `Se crearon automáticamente ${autoCreated} productos nuevos (no existían en maestros).\n${errorLog}`;
          }

          const log = await prisma.importLog.create({
            data: {
              userId: finalUserId,
              entityType: 'STOCK',
              fileName: filePath.split('/').pop()?.split('\\').pop() || 'unknown',
              readCount: read,
              insertedCount: inserted,
              updatedCount: autoCreated,
              errorCount: errors,
              errorLog,
              status: errors > 0 ? 'CON_ERRORES' : 'EXITOSO'
            }
          });

          resolve(log);
        } catch (txErr) {
          reject(txErr);
        }
      });
  });
};
