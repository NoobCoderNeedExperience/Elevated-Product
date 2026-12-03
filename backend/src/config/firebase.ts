import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import type { AppEnv } from './env';

export interface DbSnapshot {
  exists(): boolean;
  val(): unknown;
  child(path: string): DbSnapshot;
}

export interface DbQuery {
  orderByChild(path: string): DbQuery;
  equalTo(value: string | number | boolean | null): DbQuery;
  startAt(value: string | number | boolean | null, key?: string): DbQuery;
  endAt(value: string | number | boolean | null, key?: string): DbQuery;
  limitToFirst(limit: number): DbQuery;
  limitToLast(limit: number): DbQuery;
  get(): Promise<DbSnapshot>;
}

export interface TransactionResult {
  committed: boolean;
  snapshot: DbSnapshot;
}

export interface DbRef extends DbQuery {
  set(value: unknown): Promise<void>;
  update(values: Record<string, unknown>): Promise<void>;
  remove(): Promise<void>;
  transaction(
    transactionUpdate: (currentData: unknown) => unknown,
  ): Promise<TransactionResult>;
}

export interface RtdbDatabase {
  ref(path?: string): DbRef;
}

export interface DecodedIdToken {
  uid: string;
  email?: string;
}

export interface AuthVerifier {
  verifyIdToken(token: string, checkRevoked?: boolean): Promise<DecodedIdToken>;
}

export interface FirebaseServices {
  db: RtdbDatabase;
  auth: AuthVerifier;
}

export function initFirebase(env: AppEnv): FirebaseServices {
  if (env.nodeEnv === 'production' && (env.firebaseDatabaseEmulatorHost || env.firebaseAuthEmulatorHost)) {
    throw new Error('Refusing to initialize Firebase Emulator in production');
  }

  if (env.firebaseDatabaseEmulatorHost) {
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = env.firebaseDatabaseEmulatorHost;
  }
  if (env.firebaseAuthEmulatorHost) {
    process.env.FIREBASE_AUTH_EMULATOR_HOST = env.firebaseAuthEmulatorHost;
  }

  if (getApps().length === 0) {
    const databaseURL =
      env.firebaseDatabaseUrl ??
      (env.firebaseDatabaseEmulatorHost
        ? `http://${env.firebaseDatabaseEmulatorHost}/?ns=${env.firebaseProjectId ?? 'elevated-smart-aquarium'}`
        : undefined);

    if (!databaseURL) {
      throw new Error('FIREBASE_DATABASE_URL is required to initialize Firebase');
    }

    const useEmulator = Boolean(env.firebaseDatabaseEmulatorHost || env.firebaseAuthEmulatorHost);
    initializeApp({
      ...(useEmulator ? {} : { credential: applicationDefault() }),
      ...(env.firebaseProjectId ? { projectId: env.firebaseProjectId } : {}),
      databaseURL,
    });
  }

  return {
    db: getDatabase() as unknown as RtdbDatabase,
    auth: getAuth() as unknown as AuthVerifier,
  };
}
