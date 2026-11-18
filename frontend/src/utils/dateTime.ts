export const AR_LOCALE = 'es-AR';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/;
const AR_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const TIME_24H_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function getTodayLocalISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const test = new Date(Date.UTC(year, month - 1, day));
  return (
    test.getUTCFullYear() === year &&
    test.getUTCMonth() === month - 1 &&
    test.getUTCDate() === day
  );
}

/**
 * Pure string conversion YYYY-MM-DD (or ISO prefix) -> DD/MM/AAAA without timezone shifts.
 */
export function isoToDisplayDateAR(value?: string | null): string {
  if (!value) return '';
  const match = String(value).trim().match(ISO_DATE_RE);
  if (!match) return '';
  const [, y, m, d] = match;
  return `${d}/${m}/${y}`;
}

/**
 * Parses DD/MM/AAAA into YYYY-MM-DD, validating real calendar dates.
 */
export function parseDisplayDateARToISO(display: string): string | null {
  const match = display.trim().match(AR_DATE_RE);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Formats date-only values (deliveryDate, ProcessTimeLog.date, YYYY-MM-DD strings) as DD/MM/AAAA
 * without shifting +/- 1 day due to local timezone offset.
 */
export function formatDateOnlyAR(value?: string | Date | null): string {
  if (!value) return '-';
  if (typeof value === 'string') {
    const direct = isoToDisplayDateAR(value);
    if (direct) return direct;
  }
  try {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return new Intl.DateTimeFormat(AR_LOCALE, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  } catch {
    return String(value);
  }
}

/**
 * Formats timestamp values (createdAt, updatedAt, closedAt) in local time as DD/MM/AAAA.
 */
export function formatDateAR(value?: string | Date | null): string {
  if (!value) return '-';
  try {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return new Intl.DateTimeFormat(AR_LOCALE, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d);
  } catch {
    return String(value);
  }
}

/**
 * Formats timestamp values as DD/MM/AAAA HH:mm in strict 24-hour format (no AM/PM).
 */
export function formatDateTimeAR(value?: string | Date | null): string {
  if (!value) return '-';
  try {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const datePart = new Intl.DateTimeFormat(AR_LOCALE, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d);
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${datePart} ${hours}:${minutes}`;
  } catch {
    return String(value);
  }
}

/**
 * Formats ProcessTimeLog startTime/endTime (stored as UTC wall-clock) as strict 24h HH:mm (00:00..23:59).
 */
export function formatLogTime24h(value?: string | Date | null): string {
  if (!value) return '-';
  if (typeof value === 'string' && TIME_24H_RE.test(value.trim())) {
    return value.trim();
  }
  try {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const hours = String(d.getUTCHours()).padStart(2, '0');
    const minutes = String(d.getUTCMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  } catch {
    return String(value);
  }
}

/**
 * Parses a date-only string (YYYY-MM-DD or ISO midnight UTC) to local midnight Date for safe day comparisons.
 */
export function parseDateOnlyToLocalDate(value?: string | Date | null): Date | null {
  if (!value) return null;
  const str = value instanceof Date ? value.toISOString() : String(value);
  const match = str.trim().match(ISO_DATE_RE);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (!isValidCalendarDate(year, month, day)) return null;
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

export function isValidTime24h(value: string): boolean {
  return TIME_24H_RE.test(value.trim());
}
