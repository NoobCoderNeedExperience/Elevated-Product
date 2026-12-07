import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '..');
const backendDir = path.resolve(frontendDir, '../backend');

const AUTH_EMU = 'http://127.0.0.1:9099';
const RTDB_EMU = 'http://127.0.0.1:9000';
const NS = 'demo-elevated-product-default-rtdb';
const BACKEND_PORT = '3001';
const FRONTEND_PORT = '4174';

function sha256Hex(val) {
  return crypto.createHash('sha256').update(val).digest('hex');
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function createAuthUser(email, password) {
  const res = await fetch(
    `${AUTH_EMU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  if (!res.ok) {
    throw new Error(`Failed to create user ${email}: ${await res.text()}`);
  }
  const data = await res.json();
  return data.localId;
}

async function seedEmulatorData() {
  const admin1Uid = await createAuthUser('admin1@elevated.local', 'Pass123456!');
  const viewer1Uid = await createAuthUser('viewer1@elevated.local', 'Pass123456!');
  const admin2Uid = await createAuthUser('admin2@elevated.local', 'Pass123456!');

  const nowIso = new Date().toISOString();
  const seedPayload = {
    devices: {
      'dev-01': {
        device_id: 'dev-01',
        tank_id: 'tank-01',
        token_hash: sha256Hex('dev-local-secret-token'),
        revoked: false,
        last_seen_at: nowIso,
        created_at: nowIso,
      },
      'dev-02': {
        device_id: 'dev-02',
        tank_id: 'tank-02',
        token_hash: sha256Hex('dev-02-local-secret-token'),
        revoked: false,
        last_seen_at: nowIso,
        created_at: nowIso,
      },
    },
    tank_members: {
      'tank-01': {
        [admin1Uid]: { role: 'admin' },
        [viewer1Uid]: { role: 'viewer' },
      },
      'tank-02': {
        [admin2Uid]: { role: 'admin' },
      },
    },
    calibrations: {
      'tank-01': {
        'ph-cal-01': {
          calibration_id: 'ph-cal-01',
          tank_id: 'tank-01',
          device_id: 'dev-01',
          standard_ph: 7.0,
          measured_ph: 7.02,
          deviation: 0.02,
          is_valid: true,
          calibrated_at: nowIso,
        },
      },
    },
    tanks: {
      'tank-01': {
        feeding_schedule: {
          schedule_id: 'sched-01',
          enabled: true,
          timezone: 'Asia/Ho_Chi_Minh',
          days_of_week: [1, 2, 3, 4, 5, 6, 7],
          times: ['08:00', '18:00'],
          updated_at: nowIso,
        },
      },
    },
  };

  const res = await fetch(`${RTDB_EMU}/.json?ns=${NS}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify(seedPayload),
  });
  if (!res.ok) {
    throw new Error(`Failed to seed RTDB emulator: ${await res.text()}`);
  }
}

async function main() {
  await seedEmulatorData();

  const backend = spawn('node', ['dist/src/server.js'], {
    cwd: backendDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: BACKEND_PORT,
      FIREBASE_PROJECT_ID: 'demo-elevated-product',
      FIREBASE_DATABASE_URL: `${RTDB_EMU}?ns=${NS}`,
      FIREBASE_DATABASE_EMULATOR_HOST: '127.0.0.1:9000',
      FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
      CORS_ORIGINS: `http://127.0.0.1:${FRONTEND_PORT}`,
      FEEDING_ENABLED: 'true',
      DEVICE_ID: 'dev-01',
      TANK_ID: 'tank-01',
      DEVICE_API_KEY: 'dev-local-secret-token',
    },
  });

  const vite = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', FRONTEND_PORT], {
    cwd: frontendDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_APP_MODE: 'emulator',
      VITE_API_BASE_URL: `http://127.0.0.1:${BACKEND_PORT}/api/v1`,
      VITE_FIREBASE_AUTH_EMULATOR_HOST: AUTH_EMU,
      VITE_DEFAULT_TANK_ID: 'tank-01',
      VITE_CONFIGURED_TANKS: 'tank-01,tank-02',
    },
  });

  try {
    await waitForHttp(`http://127.0.0.1:${BACKEND_PORT}/api/v1/health`);
    await waitForHttp(`http://127.0.0.1:${FRONTEND_PORT}/login`);

    const pw = spawn('npx', ['playwright', 'test', '--config', 'playwright.integration.config.ts'], {
      cwd: frontendDir,
      stdio: 'inherit',
    });

    const code = await new Promise((resolve) => {
      pw.on('exit', (c) => resolve(c ?? 1));
    });
    process.exitCode = code;
  } finally {
    backend.kill('SIGTERM');
    vite.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
