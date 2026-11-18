/**
 * Sanitizes audit payload objects to redact sensitive information such as password hashes,
 * tokens, API keys, or raw passwords before storing in audit logs or returning via API.
 */
export function sanitizeAuditDetails(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeAuditDetails);

  const clean: any = {};
  for (const [k, v] of Object.entries(obj)) {
    const lk = k.toLowerCase();
    if (
      lk === 'passwordhash' ||
      lk === 'password' ||
      lk === 'pass' ||
      lk === 'token' ||
      lk === 'refreshtoken' ||
      lk === 'secret'
    ) {
      clean[k] = '[REDACTADO]';
    } else if (typeof v === 'object' && v !== null) {
      clean[k] = sanitizeAuditDetails(v);
    } else if (typeof v === 'string' && (v.startsWith('scrypt:') || v.startsWith('Bearer '))) {
      clean[k] = '[REDACTADO]';
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

/**
 * Sanitizes a string detail payload (often JSON or free text in SystemAuditLog.details)
 */
export function sanitizeAuditDetailsString(rawDetails: string | null | undefined): string {
  if (!rawDetails) return '';
  let str = String(rawDetails);
  try {
    const parsed = JSON.parse(str);
    return JSON.stringify(sanitizeAuditDetails(parsed));
  } catch {
    // If not valid JSON, apply regex masks
    return str
      .replace(/"passwordHash"\s*:\s*"[^"]+"/gi, '"passwordHash":"[REDACTADO]"')
      .replace(/scrypt:[a-f0-9:]+/gi, '[REDACTADO]');
  }
}
