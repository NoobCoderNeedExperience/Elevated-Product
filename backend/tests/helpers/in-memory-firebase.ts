import type {
  AuthVerifier,
  DbQuery,
  DbRef,
  DbSnapshot,
  DecodedIdToken,
  FirebaseServices,
  RtdbDatabase,
  TransactionResult,
} from '../../src/config/firebase';
import type { AppEnv } from '../../src/config/env';
import type { Clock } from '../../src/utils/clock';

function clone<T>(val: T): T {
  if (val === undefined || val === null) return val;
  return JSON.parse(JSON.stringify(val)) as T;
}

function getAtPath(root: Record<string, unknown>, path: string): unknown {
  const parts = path.split('/').filter(Boolean);
  let cur: unknown = root;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object') return null;
    cur = (cur as Record<string, unknown>)[part];
    if (cur === undefined) return null;
  }
  return clone(cur);
}

function setAtPath(root: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return;
  let cur: Record<string, unknown> = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    if (!cur[key] || typeof cur[key] !== 'object') {
      cur[key] = {};
    }
    cur = cur[key] as Record<string, unknown>;
  }
  const lastKey = parts[parts.length - 1]!;
  if (value === null || value === undefined) {
    delete cur[lastKey];
  } else {
    cur[lastKey] = clone(value);
  }
}

class InMemorySnapshot implements DbSnapshot {
  constructor(private readonly data: unknown) {}

  exists(): boolean {
    return this.data !== null && this.data !== undefined;
  }

  val(): unknown {
    return clone(this.data);
  }

  child(path: string): DbSnapshot {
    if (!this.data || typeof this.data !== 'object') {
      return new InMemorySnapshot(null);
    }
    return new InMemorySnapshot(getAtPath(this.data as Record<string, unknown>, path));
  }
}

interface QueryState {
  orderBy?: string;
  equalToVal?: unknown;
  startAtVal?: unknown;
  startAtKey?: string;
  endAtVal?: unknown;
  endAtKey?: string;
  limitFirst?: number;
  limitLast?: number;
}

class InMemoryQuery implements DbQuery {
  constructor(
    protected readonly db: InMemoryRtdb,
    protected readonly path: string,
    protected readonly state: QueryState = {},
  ) {}

  orderByChild(childPath: string): DbQuery {
    return new InMemoryQuery(this.db, this.path, { ...this.state, orderBy: childPath });
  }

  equalTo(value: string | number | boolean | null): DbQuery {
    return new InMemoryQuery(this.db, this.path, { ...this.state, equalToVal: value });
  }

  startAt(value: string | number | boolean | null, key?: string): DbQuery {
    return new InMemoryQuery(this.db, this.path, {
      ...this.state,
      startAtVal: value,
      startAtKey: key,
    });
  }

  endAt(value: string | number | boolean | null, key?: string): DbQuery {
    return new InMemoryQuery(this.db, this.path, {
      ...this.state,
      endAtVal: value,
      endAtKey: key,
    });
  }

  limitToFirst(limit: number): DbQuery {
    return new InMemoryQuery(this.db, this.path, { ...this.state, limitFirst: limit });
  }

  limitToLast(limit: number): DbQuery {
    return new InMemoryQuery(this.db, this.path, { ...this.state, limitLast: limit });
  }

  async get(): Promise<DbSnapshot> {
    this.db.maybeThrow();
    const raw = getAtPath(this.db.root, this.path);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return new InMemorySnapshot(raw);
    }

    let entries = Object.entries(raw as Record<string, unknown>);
    const {
      orderBy,
      equalToVal,
      startAtVal,
      startAtKey,
      endAtVal,
      endAtKey,
      limitFirst,
      limitLast,
    } = this.state;

    if (orderBy) {
      entries.sort(([ka, a], [kb, b]) => {
        const va = a && typeof a === 'object' ? (a as Record<string, unknown>)[orderBy] : undefined;
        const vb = b && typeof b === 'object' ? (b as Record<string, unknown>)[orderBy] : undefined;
        if (va !== vb) {
          if (va === undefined || va === null) return -1;
          if (vb === undefined || vb === null) return 1;
          return String(va) < String(vb) ? -1 : 1;
        }
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    }

    if (equalToVal !== undefined && orderBy) {
      entries = entries.filter(([, item]) => {
        const v = item && typeof item === 'object' ? (item as Record<string, unknown>)[orderBy] : undefined;
        return v === equalToVal;
      });
    }
    if (startAtVal !== undefined && orderBy) {
      const startStr = String(startAtVal);
      entries = entries.filter(([k, item]) => {
        const v = item && typeof item === 'object' ? (item as Record<string, unknown>)[orderBy] : undefined;
        if (v === undefined || v === null) return false;
        const vStr = String(v);
        if (vStr > startStr) return true;
        if (vStr < startStr) return false;
        return startAtKey === undefined || k >= startAtKey;
      });
    }
    if (endAtVal !== undefined && orderBy) {
      const endStr = String(endAtVal);
      entries = entries.filter(([k, item]) => {
        const v = item && typeof item === 'object' ? (item as Record<string, unknown>)[orderBy] : undefined;
        if (v === undefined || v === null) return false;
        const vStr = String(v);
        if (vStr < endStr) return true;
        if (vStr > endStr) return false;
        return endAtKey === undefined || k <= endAtKey;
      });
    }
    if (limitFirst !== undefined) {
      entries = entries.slice(0, limitFirst);
    }
    if (limitLast !== undefined) {
      entries = entries.slice(-limitLast);
    }

    if (entries.length === 0) {
      return new InMemorySnapshot(null);
    }
    return new InMemorySnapshot(Object.fromEntries(entries));
  }
}

class InMemoryRef extends InMemoryQuery implements DbRef {
  async set(value: unknown): Promise<void> {
    this.db.maybeThrow();
    setAtPath(this.db.root, this.path, value);
  }

  async update(values: Record<string, unknown>): Promise<void> {
    this.db.maybeThrow();
    const existing = getAtPath(this.db.root, this.path);
    const base =
      existing && typeof existing === 'object' && !Array.isArray(existing)
        ? (existing as Record<string, unknown>)
        : {};
    for (const [k, v] of Object.entries(values)) {
      if (v === null || v === undefined) {
        delete base[k];
      } else {
        base[k] = clone(v);
      }
    }
    setAtPath(this.db.root, this.path, base);
  }

  async remove(): Promise<void> {
    this.db.maybeThrow();
    setAtPath(this.db.root, this.path, null);
  }

  async transaction(
    transactionUpdate: (currentData: unknown) => unknown,
  ): Promise<TransactionResult> {
    this.db.maybeThrow();
    const current = getAtPath(this.db.root, this.path);
    const next = transactionUpdate(current);
    if (next === undefined) {
      return {
        committed: false,
        snapshot: new InMemorySnapshot(current),
      };
    }
    setAtPath(this.db.root, this.path, next);
    return {
      committed: true,
      snapshot: new InMemorySnapshot(next),
    };
  }
}

export class InMemoryRtdb implements RtdbDatabase {
  public root: Record<string, unknown> = {};
  private failOnceMessage: string | null = null;

  failNextOperation(message = 'Simulated RTDB failure'): void {
    this.failOnceMessage = message;
  }

  maybeThrow(): void {
    if (this.failOnceMessage) {
      const msg = this.failOnceMessage;
      this.failOnceMessage = null;
      throw new Error(msg);
    }
  }

  ref(path = ''): DbRef {
    return new InMemoryRef(this, path);
  }
}

export class MockAuthVerifier implements AuthVerifier {
  private readonly tokens = new Map<string, DecodedIdToken>();
  private readonly revokedUids = new Set<string>();
  private readonly disabledUids = new Set<string>();
  public lastCheckRevokedArgs: Array<boolean | undefined> = [];

  registerToken(token: string, user: DecodedIdToken): void {
    this.tokens.set(token, user);
  }

  revokeUser(uid: string): void {
    this.revokedUids.add(uid);
  }

  disableUser(uid: string): void {
    this.disabledUids.add(uid);
  }

  async verifyIdToken(token: string, checkRevoked?: boolean): Promise<DecodedIdToken> {
    this.lastCheckRevokedArgs.push(checkRevoked);
    const user = this.tokens.get(token);
    if (!user) {
      const err = new Error('Invalid token') as Error & { code: string };
      err.code = 'auth/invalid-id-token';
      throw err;
    }
    if (checkRevoked) {
      if (this.disabledUids.has(user.uid)) {
        const err = new Error('User account is disabled') as Error & { code: string };
        err.code = 'auth/user-disabled';
        throw err;
      }
      if (this.revokedUids.has(user.uid)) {
        const err = new Error('ID token has been revoked') as Error & { code: string };
        err.code = 'auth/id-token-revoked';
        throw err;
      }
    }
    return user;
  }
}

export class FakeClock implements Clock {
  private currentMs: number;

  constructor(initialIso = '2026-12-03T07:00:00.000Z') {
    this.currentMs = Date.parse(initialIso);
  }

  now(): number {
    return this.currentMs;
  }

  nowIso(): string {
    return new Date(this.currentMs).toISOString();
  }

  advanceBy(ms: number): void {
    this.currentMs += ms;
  }

  setIso(iso: string): void {
    this.currentMs = Date.parse(iso);
  }
}

export function createTestContext(overrides?: Partial<AppEnv>) {
  const db = new InMemoryRtdb();
  const auth = new MockAuthVerifier();
  const clock = new FakeClock();
  const firebase: FirebaseServices = { db, auth };
  const env: AppEnv = {
    nodeEnv: 'test',
    port: 3000,
    corsOrigins: ['http://localhost:5173'],
    logLevel: 'silent',
    feedingEnabled: false,
    deviceId: 'dev-01',
    tankId: 'tank-01',
    deviceApiKey: 'test-device-secret',
    ...overrides,
  };
  return { db, auth, clock, firebase, env };
}
