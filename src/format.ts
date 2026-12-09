import type { Row } from './client.js';

/** The API sends almost every value as a string, uses "" and "0000-00-00" for "none", and money in dollars. */

const EMPTY_DATES = /^0000-00-00/;

export function text(row: Row, key: string): string | null {
  const v = row[key];
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return String(v);
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (s === '' || EMPTY_DATES.test(s)) return null;
  return s;
}

/** A date field; "2026-12-05 00:00:00" (a date with no real time) becomes "2026-12-05". */
export function day(row: Row, key: string): string | null {
  const s = text(row, key);
  return s === null ? null : s.replace(/[ T]00:00:00$/, '');
}

/** "1" -> "on", "0" -> "off", anything else as sent. */
export function onOff(row: Row, key: string): string | null {
  const s = text(row, key);
  return s === '1' ? 'on' : s === '0' ? 'off' : s;
}

export function int(row: Row, key: string): number | null {
  const s = text(row, key);
  if (s === null || !/^-?\d+$/.test(s)) return null;
  return Number(s);
}

/** Dollars as a number with cents, e.g. 129.5 -> 129.5. Null when the field is missing. */
export function dollars(row: Row, key: string): number | null {
  const s = text(row, key);
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export function joinName(row: Row): string | null {
  const parts = [text(row, 'fname'), text(row, 'lname')].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(' ') : null;
}

export function address(row: Row, prefix: '' | 'billing'): string | null {
  const k = (field: string) => (prefix === '' ? field : `${prefix}${field[0]?.toUpperCase() ?? ''}${field.slice(1)}`);
  const street = text(row, k('address'));
  const city = text(row, k('city'));
  const state = text(row, k('state'));
  const zip = text(row, k('zip'));
  const tail = [city, [state, zip].filter(Boolean).join(' ')].filter((p) => p !== null && p !== '').join(', ');
  const full = [street, tail].filter((p) => p !== null && p !== '').join(', ');
  return full === '' ? null : full;
}

export function autopay(row: Row): string | null {
  const s = text(row, 'aPay');
  if (s === null) return null;
  const v = s.toLowerCase();
  if (v === '0' || v === 'no') return 'off';
  if (v === '1' || v === 'cc') return 'card';
  if (v === '2' || v === 'ach') return 'bank account';
  return s;
}

/** Drops null fields so the answer stays short. */
export function compact<T extends Record<string, unknown>>(o: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(o) as [keyof T, T[keyof T]][]) {
    if (v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)) out[k] = v;
  }
  return out;
}

/** Days between two YYYY-MM-DD dates, inclusive of both ends. */
export function daySpan(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

export function isRealDate(s: string): boolean {
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}
