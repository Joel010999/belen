import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env.local'), override: true });
dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), override: true });
dotenv.config({ path: path.resolve(process.cwd(), 'backend/.env.local'), override: true });
dotenv.config({ path: path.resolve(__dirname, '../.env.local'), override: true });
dotenv.config({ path: path.resolve(__dirname, '../../backend/.env.local'), override: true });
dotenv.config();

import { PrismaClient } from '@prisma/client';
import { pickAvailableBadgeColor } from '../utils/userColorUtils';
import { sanitizeAuditDetails } from '../utils/sanitizeUtils';
import { getAuditContext } from './auditContext';

function getSilcarDatabaseUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  const targetSchema = process.env.DB_SCHEMA || 'silcar';
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.set('schema', targetSchema);
    return parsed.toString();
  } catch {
    if (rawUrl.includes('schema=')) {
      return rawUrl.replace(/schema=[^&]+/, `schema=${targetSchema}`);
    }
    return rawUrl.includes('?') ? `${rawUrl}&schema=${targetSchema}` : `${rawUrl}?schema=${targetSchema}`;
  }
}

const rawDbUrl = process.env.DATABASE_URL || '';
const silcarDbUrl = getSilcarDatabaseUrl(rawDbUrl);

const basePrisma = new PrismaClient({
  datasources: {
    db: { url: silcarDbUrl }
  }
});

const prisma = basePrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        // Auto-assign an available persistent badgeColor whenever a new User is created without one
        if (model === 'User' && (operation === 'create' || operation === 'upsert')) {
          const targetData: any = operation === 'create' ? (args as any)?.data : (args as any)?.create;
          if (targetData && !targetData.badgeColor) {
            try {
              const existingUsers = await basePrisma.user.findMany({
                select: { badgeColor: true }
              });
              targetData.badgeColor = pickAvailableBadgeColor(
                existingUsers.map((u) => u.badgeColor),
                existingUsers.length + 1
              );
            } catch (colorErr) {
              console.warn('Could not auto-assign badgeColor on User create:', colorErr);
            }
          }
        }

        const result = await query(args);
        
        const mutations = ['create', 'update', 'delete', 'upsert', 'createMany', 'updateMany', 'deleteMany'];
        if (mutations.includes(operation) && model !== 'SystemAuditLog') {
          try {
             const auditCtx = getAuditContext();
             let extractedUserId: number | null = auditCtx?.userId ?? null;
             let extractedUserStr: string | null = auditCtx?.username || auditCtx?.name || null;

             const dataObj: any = (args as any)?.data || {};
             if (!extractedUserId && dataObj && typeof dataObj === 'object') {
               if (dataObj.userId) extractedUserId = parseInt(dataObj.userId);
               else if (dataObj.creatorId) extractedUserId = parseInt(dataObj.creatorId);
             }

             // Para updates sobre User, extraer del where si es posible
             if (!extractedUserId && operation === 'update' && (args as any)?.where) {
               const w: any = (args as any).where;
               if (model === 'User' && w.id) extractedUserId = parseInt(w.id);
             }

             await basePrisma.systemAuditLog.create({
               data: {
                 action: operation.toUpperCase(),
                 entity: model || 'Unknown',
                 details: JSON.stringify(sanitizeAuditDetails(args)),
                 userId: extractedUserId,
                 userStr: extractedUserStr
               }
             });
          } catch(e) {
            console.error("Failed to write to SystemAuditLog:", e);
          }
        }
        return result;
      }
    }
  }
});

// Polyfill for operations that might expect an unextended prisma in older setups or specific types
export default prisma as any;
