import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { sha256Hex } from '../../src/utils/rtdb';
import { createTestContext } from '../helpers/in-memory-firebase';

function makeValidPayload(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: 1,
    message_id: 'dev-01-1042',
    device_id: 'dev-01',
    tank_id: 'tank-01',
    uptime_ms: 1042000,
    measured_at: '2026-12-03T07:00:00Z',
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
    ...overrides,
  };
}

describe('POST /api/v1/devices/:device_id/readings', () => {
  it('accepts valid telemetry and returns 201', async () => {
    const { app, db } = (() => {
      const ctx = createTestContext();
      return { app: createApp(ctx), ...ctx };
    })();

    const res = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeValidPayload());

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message_id: 'dev-01-1042',
      received_at: '2026-12-03T07:00:00.000Z',
      duplicate: false,
    });

    const stored = (await db.ref('tanks/tank-01/readings/dev-01-1042').get()).val() as Record<
      string,
      unknown
    >;
    expect(stored.message_id).toBe('dev-01-1042');
    expect(stored.received_at).toBe('2026-12-03T07:00:00.000Z');
  });

  it('returns 200 on identical duplicate without changing received_at', async () => {
    const ctx = createTestContext();
    const app = createApp(ctx);
    const payload = makeValidPayload();

    const first = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(payload);
    expect(first.status).toBe(201);

    ctx.clock.advanceBy(15_000);

    const second = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(payload);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect(second.body.received_at).toBe(first.body.received_at);
  });

  it('returns 409 on conflicting duplicate with same message_id', async () => {
    const ctx = createTestContext();
    const app = createApp(ctx);

    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeValidPayload());

    const conflict = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(
        makeValidPayload({
          temperature: { value: 27.5, unit: 'degC', status: 'ok', error_code: null },
        }),
      );

    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('MESSAGE_ID_CONFLICT');
  });

  it('handles concurrent identical requests with only one raw reading', async () => {
    const ctx = createTestContext();
    const app = createApp(ctx);
    const payload = makeValidPayload();

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer test-device-secret')
        .send(payload),
      request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer test-device-secret')
        .send(payload),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 201]);

    const readings = (await ctx.db.ref('tanks/tank-01/readings').get()).val() as Record<
      string,
      unknown
    >;
    expect(Object.keys(readings)).toHaveLength(1);
  });

  it('returns 401 for missing or invalid device credential', async () => {
    const ctx = createTestContext();
    const app = createApp(ctx);

    const noAuth = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .send(makeValidPayload());
    expect(noAuth.status).toBe(401);

    const badAuth = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer wrong-token')
      .send(makeValidPayload());
    expect(badAuth.status).toBe(401);
  });

  it('supports per-device hashed token and rejects revoked device with 403', async () => {
    const ctx = createTestContext({ deviceApiKey: undefined, deviceId: undefined, tankId: undefined });
    await ctx.db.ref('devices/dev-02').set({
      device_id: 'dev-02',
      tank_id: 'tank-02',
      token_hash: sha256Hex('secret-dev-02'),
      revoked: false,
    });
    const app = createApp(ctx);

    const okRes = await request(app)
      .post('/api/v1/devices/dev-02/readings')
      .set('Authorization', 'Bearer secret-dev-02')
      .send(makeValidPayload({ device_id: 'dev-02', tank_id: 'tank-02', message_id: 'dev-02-1' }));
    expect(okRes.status).toBe(201);

    await ctx.db.ref('devices/dev-02').update({ revoked: true });
    const revokedRes = await request(app)
      .post('/api/v1/devices/dev-02/readings')
      .set('Authorization', 'Bearer secret-dev-02')
      .send(makeValidPayload({ device_id: 'dev-02', tank_id: 'tank-02', message_id: 'dev-02-2' }));
    expect(revokedRes.status).toBe(403);
  });

  it('returns 403 for wrong device identity or wrong tank mapping', async () => {
    const ctx = createTestContext();
    const app = createApp(ctx);

    const wrongUrlDevice = await request(app)
      .post('/api/v1/devices/dev-99/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeValidPayload({ device_id: 'dev-99' }));
    expect(wrongUrlDevice.status).toBe(403);

    const wrongBodyDevice = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeValidPayload({ device_id: 'dev-99' }));
    expect(wrongBodyDevice.status).toBe(403);

    const wrongTank = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeValidPayload({ tank_id: 'tank-99' }));
    expect(wrongTank.status).toBe(403);
  });

  it('returns 400 for invalid sensor schema', async () => {
    const ctx = createTestContext();
    const app = createApp(ctx);

    const badUnit = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(
        makeValidPayload({
          temperature: { value: 26.2, unit: 'F', status: 'ok', error_code: null },
        }),
      );
    expect(badUnit.status).toBe(400);
    expect(badUnit.body.error.code).toBe('INVALID_READING');

    const okWithNullValue = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(
        makeValidPayload({
          ph: { value: null, unit: 'pH', status: 'ok', error_code: null },
        }),
      );
    expect(okWithNullValue.status).toBe(400);
  });

  it('keeps valid sensor when the other sensor fails and restores null value', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('user-token', { uid: 'u1' });
    await ctx.db.ref('tank_members/tank-01/u1').set(true);
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(
        makeValidPayload({
          ph: {
            value: null,
            unit: 'pH',
            status: 'error',
            error_code: 'READ_TIMEOUT',
            calibration_id: 'ph-cal-01',
          },
        }),
      );
    expect(res.status).toBe(201);

    const latest = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-token');

    expect(latest.status).toBe(200);
    expect(latest.body.temperature.value).toBe(26.2);
    expect(latest.body.temperature.status).toBe('ok');
    expect(latest.body.ph.value).toBeNull();
    expect(latest.body.ph.status).toBe('error');
    expect(latest.body.ph.error_code).toBe('READ_TIMEOUT');
  });

  it('does not overwrite newer latest with delayed reading', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('user-token', { uid: 'u1' });
    await ctx.db.ref('tank_members/tank-01/u1').set(true);
    const app = createApp(ctx);

    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(
        makeValidPayload({
          message_id: 'dev-01-newer',
          measured_at: '2026-12-03T07:00:00Z',
          temperature: { value: 26.5, unit: 'degC', status: 'ok', error_code: null },
        }),
      );

    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(
        makeValidPayload({
          message_id: 'dev-01-older',
          measured_at: '2026-12-03T06:55:00Z',
          temperature: { value: 24.0, unit: 'degC', status: 'ok', error_code: null },
        }),
      );

    const latest = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-token');

    expect(latest.status).toBe(200);
    expect(latest.body.temperature.value).toBe(26.5);
    expect(latest.body.temperature.measured_at).toBe('2026-12-03T07:00:00Z');
  });

  it('marks unverified timestamp with time_unverified=true and quality flag', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('user-token', { uid: 'u1' });
    await ctx.db.ref('tank_members/tank-01/u1').set(true);
    const app = createApp(ctx);

    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeValidPayload({ measured_at: null }));

    const latest = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-token');
    expect(latest.body.temperature.time_unverified).toBe(true);
    expect(latest.body.temperature.measured_at).toBeNull();

    const history = await request(app)
      .get('/api/v1/tanks/tank-01/readings')
      .set('Authorization', 'Bearer user-token');
    expect(history.body.items[0].quality_flags).toContain('time_unverified');
  });

  it('returns consistent 500 error on database failure', async () => {
    const ctx = createTestContext();
    const app = createApp(ctx);
    ctx.db.failNextOperation('RTDB connection lost');

    const res = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeValidPayload());

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  });
});
