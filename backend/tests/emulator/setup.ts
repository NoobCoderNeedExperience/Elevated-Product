import http from 'node:http';
import type { Express } from 'express';
import { getApps, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { loadEnv, type AppEnv } from '../../src/config/env';
import { initFirebase, type FirebaseServices } from '../../src/config/firebase';

export const DEMO_PROJECT_ID = 'demo-elevated-product';
export const DEMO_DATABASE_NS = `${DEMO_PROJECT_ID}-default-rtdb`;
export const DEFAULT_RTDB_EMULATOR_HOST = '127.0.0.1:9000';
export const DEFAULT_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

function assertLocalEmulatorHost(host: string | undefined, name: string): string {
  if (!host) {
    throw new Error(`${name} must be set for emulator tests (fail-closed)`);
  }
  const hostname = host.split(':')[0];
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
    throw new Error(`${name} must point to localhost/127.0.0.1, got: ${host}`);
  }
  return host;
}

export function getEmulatorEnv(overrides: Partial<AppEnv> = {}): AppEnv {
  const dbHost = assertLocalEmulatorHost(
    process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? DEFAULT_RTDB_EMULATOR_HOST,
    'FIREBASE_DATABASE_EMULATOR_HOST',
  );
  const authHost = assertLocalEmulatorHost(
    process.env.FIREBASE_AUTH_EMULATOR_HOST ?? DEFAULT_AUTH_EMULATOR_HOST,
    'FIREBASE_AUTH_EMULATOR_HOST',
  );

  // Never allow production service account credentials in emulator tests
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = dbHost;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;

  const base = loadEnv({
    NODE_ENV: 'test',
    PORT: '3000',
    FIREBASE_PROJECT_ID: DEMO_PROJECT_ID,
    FIREBASE_DATABASE_URL: `http://${dbHost}/?ns=${DEMO_DATABASE_NS}`,
    FIREBASE_DATABASE_EMULATOR_HOST: dbHost,
    FIREBASE_AUTH_EMULATOR_HOST: authHost,
    CORS_ORIGINS: 'http://localhost:5173',
    LOG_LEVEL: 'error',
    FEEDING_ENABLED: 'true',
  });

  return {
    ...base,
    ...overrides,
  };
}

let cachedFirebase: FirebaseServices | null = null;

export function getEmulatorFirebase(): FirebaseServices {
  if (cachedFirebase) {
    return cachedFirebase;
  }
  const env = getEmulatorEnv();
  cachedFirebase = initFirebase(env);
  return cachedFirebase;
}

export async function resetFirebaseApps(): Promise<void> {
  cachedFirebase = null;
  await Promise.all(getApps().map((app) => deleteApp(app)));
}

export async function clearEmulatorData(): Promise<void> {
  const env = getEmulatorEnv();
  const { db } = getEmulatorFirebase();
  await db.ref().set(null);

  const authHost = env.firebaseAuthEmulatorHost!;
  const res = await fetch(
    `http://${authHost}/emulator/v1/projects/${DEMO_PROJECT_ID}/accounts`,
    { method: 'DELETE' },
  );
  if (!res.ok) {
    throw new Error(`Failed to clear Auth emulator accounts: ${res.status} ${await res.text()}`);
  }
}

export async function createEmulatorUserAndToken(params: {
  uid: string;
  email: string;
  password?: string;
}): Promise<{ uid: string; email: string; idToken: string }> {
  const env = getEmulatorEnv();
  getEmulatorFirebase();
  const password = params.password ?? 'TestPassword123!';
  const adminAuth = getAuth();

  await adminAuth.createUser({
    uid: params.uid,
    email: params.email,
    password,
    emailVerified: true,
  });

  const authHost = env.firebaseAuthEmulatorHost!;
  const signInRes = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-emulator-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: params.email,
        password,
        returnSecureToken: true,
      }),
    },
  );
  if (!signInRes.ok) {
    throw new Error(`Auth emulator sign-in failed: ${signInRes.status} ${await signInRes.text()}`);
  }
  const json = (await signInRes.json()) as { idToken: string };
  return {
    uid: params.uid,
    email: params.email,
    idToken: json.idToken,
  };
}

export async function startTestServer(
  app: Express,
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind test HTTP server');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
