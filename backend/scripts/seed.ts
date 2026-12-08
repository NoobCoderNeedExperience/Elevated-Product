import { loadEnv } from '../src/config/env';
import { initFirebase } from '../src/config/firebase';
import { sha256Hex } from '../src/utils/rtdb';

async function main(): Promise<void> {
  const env = loadEnv();
  if (env.nodeEnv === 'production') {
    console.error('Refusing to run seed script in production');
    process.exit(1);
  }
  if (!env.firebaseDatabaseEmulatorHost && !process.argv.includes('--allow-non-emulator')) {
    console.error(
      'Refusing to seed non-emulator database without --allow-non-emulator (set FIREBASE_DATABASE_EMULATOR_HOST for local emulator)',
    );
    process.exit(1);
  }

  const { db } = initFirebase(env);
  const nowMs = Date.now();
  const iso = (offsetMs: number) => new Date(nowMs + offsetMs).toISOString();

  const device1 = env.deviceId ?? 'dev-01';
  const tank1 = env.tankId ?? 'tank-01';
  const apiKey1 = env.deviceApiKey ?? 'dev-local-secret-token';

  const device2 = 'dev-02';
  const tank2 = 'tank-02';
  const apiKey2 = 'dev-02-local-secret-token';

  // 1. Devices
  await db.ref(`devices/${device1}`).set({
    device_id: device1,
    tank_id: tank1,
    token_hash: sha256Hex(apiKey1),
    revoked: false,
    last_seen_at: iso(-5_000),
    created_at: iso(-3600_000),
  });
  await db.ref(`devices/${device2}`).set({
    device_id: device2,
    tank_id: tank2,
    token_hash: sha256Hex(apiKey2),
    revoked: false,
    last_seen_at: iso(-120_000), // Stale & offline (> 45s)
    created_at: iso(-3600_000),
  });

  // 2. Tank Members (different users & permissions)
  await db.ref(`tank_members/${tank1}/dev-admin-uid`).set({ role: 'admin' });
  await db.ref(`tank_members/${tank1}/dev-viewer-uid`).set({ role: 'viewer' });
  await db.ref(`tank_members/${tank2}/dev-admin-2-uid`).set({ role: 'admin' });

  // 3. Calibrations (valid & invalid)
  await db.ref(`calibrations/${tank1}/ph-cal-01`).set({
    calibration_id: 'ph-cal-01',
    tank_id: tank1,
    device_id: device1,
    standard_ph: 7.0,
    measured_ph: 7.02,
    deviation: 0.02,
    is_valid: true,
    calibrated_at: iso(-1800_000),
  });
  await db.ref(`calibrations/${tank2}/ph-cal-bad`).set({
    calibration_id: 'ph-cal-bad',
    tank_id: tank2,
    device_id: device2,
    standard_ph: 7.0,
    measured_ph: 7.25,
    deviation: 0.25,
    is_valid: false,
    calibrated_at: iso(-1800_000),
  });

  // 4. Readings: valid, partial error, missing, stale
  await db.ref(`tanks/${tank1}/readings/seed-r1`).set({
    schema_version: 1,
    message_id: 'seed-r1',
    device_id: device1,
    tank_id: tank1,
    uptime_ms: 15000,
    measured_at: iso(-20_000),
    received_at: iso(-19_000),
    payload_hash: sha256Hex('seed-r1'),
    quality_flags: [],
    temperature: { value: 26.2, unit: 'degC', status: 'ok' },
    ph: { value: 7.1, unit: 'pH', status: 'ok', calibration_id: 'ph-cal-01' },
  });
  await db.ref(`tanks/${tank1}/readings/seed-r2`).set({
    schema_version: 1,
    message_id: 'seed-r2',
    device_id: device1,
    tank_id: tank1,
    uptime_ms: 30000,
    measured_at: iso(-5_000),
    received_at: iso(-4_000),
    payload_hash: sha256Hex('seed-r2'),
    quality_flags: ['invalid'],
    temperature: { value: 26.3, unit: 'degC', status: 'ok' },
    ph: { status: 'error', error_code: 'READ_TIMEOUT', calibration_id: 'ph-cal-01' },
  });
  await db.ref(`tanks/${tank1}/latest`).set({
    tank_id: tank1,
    temperature: {
      value: 26.3,
      unit: 'degC',
      status: 'ok',
      measured_at: iso(-5_000),
      received_at: iso(-4_000),
      time_unverified: false,
      last_valid_at: iso(-5_000),
    },
    ph: {
      unit: 'pH',
      status: 'error',
      error_code: 'READ_TIMEOUT',
      calibration_id: 'ph-cal-01',
      measured_at: iso(-5_000),
      received_at: iso(-4_000),
      time_unverified: false,
      last_valid_at: iso(-20_000),
    },
  });

  await db.ref(`tanks/${tank2}/readings/seed-r3`).set({
    schema_version: 1,
    message_id: 'seed-r3',
    device_id: device2,
    tank_id: tank2,
    uptime_ms: 10000,
    measured_at: iso(-120_000),
    received_at: iso(-119_000),
    payload_hash: sha256Hex('seed-r3'),
    quality_flags: ['missing', 'uncalibrated'],
    temperature: { status: 'missing', error_code: 'SENSOR_NOT_CONFIGURED' },
    ph: { value: 7.4, unit: 'pH', status: 'ok', calibration_id: 'ph-cal-bad' },
  });
  await db.ref(`tanks/${tank2}/latest`).set({
    tank_id: tank2,
    temperature: {
      unit: 'degC',
      status: 'missing',
      error_code: 'SENSOR_NOT_CONFIGURED',
      measured_at: iso(-120_000),
      received_at: iso(-119_000),
      time_unverified: false,
    },
    ph: {
      value: 7.4,
      unit: 'pH',
      status: 'ok',
      calibration_id: 'ph-cal-bad',
      measured_at: iso(-120_000),
      received_at: iso(-119_000),
      time_unverified: false,
    },
  });

  // 5. Feeding commands in different states
  await db.ref(`tanks/${tank1}/feed_commands/feed-seed-completed`).set({
    schema_version: 1,
    command_id: 'feed-seed-completed',
    device_id: device1,
    tank_id: tank1,
    type: 'feed_once',
    source: 'manual',
    idempotency_key: 'seed-idem-1',
    status: 'completed',
    created_at: iso(-600_000),
    expires_at: iso(-590_000),
    reported_at: iso(-598_000),
    received_at: iso(-597_000),
    published: true,
  });
  await db.ref(`tanks/${tank1}/feed_commands/feed-seed-blocked`).set({
    schema_version: 1,
    command_id: 'feed-seed-blocked',
    device_id: device1,
    tank_id: tank1,
    type: 'feed_once',
    source: 'schedule',
    idempotency_key: 'seed-idem-2',
    status: 'blocked',
    reason: 'temp_out_of_range',
    created_at: iso(-300_000),
    expires_at: iso(-290_000),
    reported_at: iso(-298_000),
    received_at: iso(-297_000),
    published: true,
  });
  await db.ref(`tanks/${tank1}/feed_commands/feed-seed-pending`).set({
    schema_version: 1,
    command_id: 'feed-seed-pending',
    device_id: device1,
    tank_id: tank1,
    type: 'feed_once',
    source: 'manual',
    idempotency_key: 'seed-idem-3',
    status: 'pending',
    created_at: iso(-2_000),
    expires_at: iso(8_000),
    published: true,
  });

  // 6. Enabled and disabled feeding schedules
  await db.ref(`tanks/${tank1}/feeding_schedule`).set({
    schedule_id: 'sched-01',
    enabled: true,
    timezone: 'Asia/Ho_Chi_Minh',
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    times: ['08:00', '18:00'],
    updated_at: iso(-3600_000),
  });
  await db.ref(`tanks/${tank2}/feeding_schedule`).set({
    schedule_id: 'sched-02',
    enabled: false,
    timezone: 'Asia/Ho_Chi_Minh',
    days_of_week: [1, 3, 5],
    times: ['09:00'],
    updated_at: iso(-3600_000),
  });

  console.log(
    `Seeded tanks (${tank1}, ${tank2}), devices (${device1}, ${device2}), users, readings, commands, schedules, and calibrations.`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
