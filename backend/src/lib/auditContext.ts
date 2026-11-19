import { AsyncLocalStorage } from 'async_hooks';

export interface AuditContext {
  userId?: number | null;
  username?: string | null;
  name?: string | null;
  role?: string | null;
}

const auditStorage = new AsyncLocalStorage<AuditContext>();

export const runWithAuditContext = <T>(context: AuditContext, fn: () => T): T => {
  return auditStorage.run(context, fn);
};

export const getAuditContext = (): AuditContext | undefined => {
  return auditStorage.getStore();
};
