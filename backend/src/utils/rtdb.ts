import crypto from 'node:crypto';
import type { DbRef, TransactionResult } from '../config/firebase';

/**
 * Firebase RTDB `transaction()` invokes the updater with `null` on its first
 * optimistic pass if the path has not been synced yet; returning `undefined`
 * on that pass aborts the transaction locally without contacting the server.
 * Priming with `once('value')` populates the RTDB sync tree when available.
 */
export async function runTransaction(
  ref: DbRef,
  updater: (currentData: unknown) => unknown,
): Promise<TransactionResult> {
  const r = ref as unknown as {
    on?: (event: string, cb: () => void) => void;
    off?: (event: string, cb: () => void) => void;
    once?: (event: string) => Promise<unknown>;
  };
  if (typeof r.on === 'function' && typeof r.off === 'function' && typeof r.once === 'function') {
    const noop = () => {};
    r.on('value', noop);
    try {
      await r.once('value');
      return await ref.transaction(updater);
    } finally {
      r.off('value', noop);
    }
  }
  return ref.transaction(updater);
}

/**
 * Recursively removes null and undefined properties before writing to Firebase RTDB,
 * because RTDB does not store null values and rejects undefined.
 */
export function stripNulls<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(stripNulls) as unknown as T;
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, child]) => child !== null && child !== undefined)
    .map(([key, child]) => [key, stripNulls(child)]);
  return Object.fromEntries(entries) as T;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
