import dotenv from 'dotenv';

dotenv.config();

type Scenario =
  | 'normal'
  | 'temp-error'
  | 'ph-error'
  | 'missing-sensor'
  | 'unsynced-time'
  | 'duplicate'
  | 'conflicting-duplicate'
  | 'backfilled'
  | 'offline'
  | 'invalid-payload';

function getArg(flag: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return fallback;
}

const baseUrl = getArg('--url', process.env.BACKEND_URL ?? 'http://localhost:3000')!;
const deviceId = getArg('--device-id', process.env.DEVICE_ID ?? 'dev-01')!;
const tankId = getArg('--tank-id', process.env.TANK_ID ?? 'tank-01')!;
const scenario = (getArg('--scenario', 'normal') ?? 'normal') as Scenario;
const intervalMs = Number(getArg('--interval', '15000'));
const runOnce = process.argv.includes('--once');
const token = process.env.DEVICE_API_KEY;

const parsedUrl = new URL(baseUrl);
const isLocal =
  parsedUrl.hostname === 'localhost' ||
  parsedUrl.hostname === '127.0.0.1' ||
  parsedUrl.hostname === '::1';

if (!isLocal && !process.argv.includes('--allow-remote')) {
  console.error('Refusing to send mock telemetry to non-local URL without --allow-remote');
  process.exit(1);
}

if (!token) {
  console.error('DEVICE_API_KEY environment variable is required');
  process.exit(1);
}

let seq = 1;
const startedAt = Date.now();

function buildPayload(currentScenario: Scenario, messageId: string): Record<string, unknown> {
  const now = new Date();
  const uptimeMs = Date.now() - startedAt + 1000;

  const base = {
    schema_version: 1,
    message_id: messageId,
    device_id: deviceId,
    tank_id: tankId,
    uptime_ms: uptimeMs,
    measured_at: now.toISOString(),
    temperature: {
      value: 26.2,
      unit: 'degC',
      status: 'ok',
      error_code: null,
    },
    ph: {
      value: 7.1,
      unit: 'pH',
      status: 'ok',
      error_code: null,
      calibration_id: 'ph-cal-01',
    },
  };

  switch (currentScenario) {
    case 'temp-error':
      return {
        ...base,
        temperature: { value: null, unit: 'degC', status: 'error', error_code: 'READ_TIMEOUT' },
      };
    case 'ph-error':
      return {
        ...base,
        ph: {
          value: null,
          unit: 'pH',
          status: 'error',
          error_code: 'READ_TIMEOUT',
          calibration_id: 'ph-cal-01',
        },
      };
    case 'missing-sensor':
      return {
        ...base,
        ph: {
          value: null,
          unit: 'pH',
          status: 'missing',
          error_code: 'SENSOR_NOT_CONFIGURED',
        },
      };
    case 'unsynced-time':
      return { ...base, measured_at: null };
    case 'backfilled':
      return {
        ...base,
        measured_at: new Date(now.getTime() - 5 * 60_000).toISOString(),
      };
    case 'invalid-payload':
      return {
        ...base,
        temperature: { value: 26.2, unit: 'F', status: 'ok', error_code: null },
      };
    default:
      return base;
  }
}

async function sendTelemetry(payload: Record<string, unknown>): Promise<void> {
  const url = `${baseUrl}/api/v1/devices/${deviceId}/readings`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  console.log(
    `[${new Date().toISOString()}] scenario=${scenario} msg=${String(payload.message_id)} status=${res.status}`,
    JSON.stringify(body),
  );
}

async function tick(): Promise<void> {
  if (scenario === 'offline') {
    console.log(`[${new Date().toISOString()}] scenario=offline (skipping telemetry send)`);
    return;
  }

  const msgId = `${deviceId}-mock-${Date.now()}-${seq++}`;
  const payload = buildPayload(scenario, msgId);
  await sendTelemetry(payload);

  if (scenario === 'duplicate') {
    await sendTelemetry(payload);
  } else if (scenario === 'conflicting-duplicate') {
    await sendTelemetry({
      ...payload,
      temperature: { value: 29.9, unit: 'degC', status: 'ok', error_code: null },
    });
  }
}

async function main(): Promise<void> {
  console.log(
    `Starting mock ESP32 device=${deviceId} tank=${tankId} scenario=${scenario} target=${baseUrl}`,
  );
  await tick();
  if (runOnce) {
    return;
  }

  const timer = setInterval(() => {
    tick().catch((err) => {
      console.error('Mock send failed:', err instanceof Error ? err.message : err);
    });
  }, intervalMs);

  const stop = () => {
    console.log('\nStopping mock device...');
    clearInterval(timer);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
