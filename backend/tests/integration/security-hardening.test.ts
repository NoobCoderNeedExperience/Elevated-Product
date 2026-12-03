import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { sha256Hex } from '../../src/utils/rtdb';
import { createTestContext } from '../helpers/in-memory-firebase';

function makeTelemetryPayload(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: 1,
    message_id: 'sec-msg-1',
    device_id: 'dev-01',
    tank_id: 'tank-01',
    uptime_ms: 1000,
    measured_at: '2026-12-03T07:00:00Z',
    temperature: {
      value: 26.0,
      unit: 'degC',
      status: 'ok',
      error_code: null,
    },
    ph: {
      value: 7.1,
      unit: 'pH',
      status: 'ok',
      error_code: null,
    },
    ...overrides,
  };
}

describe('Security Hardening Regressions', () => {
  describe('Device authentication production vs development fallback', () => {
    it('disables DEVICE_API_KEY fallback in production even when configured', async () => {
      const ctx = createTestContext({
        nodeEnv: 'production',
        deviceId: 'dev-01',
        tankId: 'tank-01',
        deviceApiKey: 'legacy-dev-fallback-key',
      });
      const app = createApp(ctx);

      // Unregistered device using DEVICE_API_KEY must be rejected in production
      const unregistered = await request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer legacy-dev-fallback-key')
        .send(makeTelemetryPayload());
      expect(unregistered.status).toBe(401);
      expect(unregistered.body.error.code).toBe('UNAUTHORIZED_DEVICE');

      // Registered device without token_hash must also be rejected in production
      await ctx.db.ref('devices/dev-01').set({
        device_id: 'dev-01',
        tank_id: 'tank-01',
        revoked: false,
      });
      const noHash = await request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer legacy-dev-fallback-key')
        .send(makeTelemetryPayload());
      expect(noHash.status).toBe(401);
      expect(noHash.body.error.code).toBe('UNAUTHORIZED_DEVICE');

      // Registered device with per-device token_hash: wrong key (even DEVICE_API_KEY) -> 401
      await ctx.db.ref('devices/dev-01').set({
        device_id: 'dev-01',
        tank_id: 'tank-01',
        token_hash: sha256Hex('prod-device-secret-01'),
        revoked: false,
      });
      const wrongCred = await request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer legacy-dev-fallback-key')
        .send(makeTelemetryPayload());
      expect(wrongCred.status).toBe(401);
      expect(wrongCred.body.error.code).toBe('UNAUTHORIZED_DEVICE');

      // Valid individual device credential succeeds in production
      const validCred = await request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer prod-device-secret-01')
        .send(makeTelemetryPayload());
      expect(validCred.status).toBe(201);

      // Revoked device is rejected with 403 in production
      await ctx.db.ref('devices/dev-01/revoked').set(true);
      const revoked = await request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer prod-device-secret-01')
        .send(makeTelemetryPayload({ message_id: 'sec-msg-2' }));
      expect(revoked.status).toBe(403);
      expect(revoked.body.error.code).toBe('DEVICE_REVOKED');
    });

    it('keeps DEVICE_API_KEY fallback functional in development while blocking revoked devices and wrong keys', async () => {
      const ctx = createTestContext({
        nodeEnv: 'development',
        deviceId: 'dev-01',
        tankId: 'tank-01',
        deviceApiKey: 'dev-only-key',
      });
      const app = createApp(ctx);

      const wrongKey = await request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer wrong-key')
        .send(makeTelemetryPayload());
      expect(wrongKey.status).toBe(401);

      const wrongDevice = await request(app)
        .post('/api/v1/devices/dev-99/readings')
        .set('Authorization', 'Bearer dev-only-key')
        .send(makeTelemetryPayload({ device_id: 'dev-99' }));
      expect(wrongDevice.status).toBe(403);

      const validDev = await request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer dev-only-key')
        .send(makeTelemetryPayload());
      expect(validDev.status).toBe(201);

      // Even in development, a revoked device in RTDB must never fall back to DEVICE_API_KEY
      await ctx.db.ref('devices/dev-01').set({
        device_id: 'dev-01',
        tank_id: 'tank-01',
        revoked: true,
      });
      const revokedDev = await request(app)
        .post('/api/v1/devices/dev-01/readings')
        .set('Authorization', 'Bearer dev-only-key')
        .send(makeTelemetryPayload({ message_id: 'sec-msg-3' }));
      expect(revokedDev.status).toBe(403);
      expect(revokedDev.body.error.code).toBe('DEVICE_REVOKED');
    });
  });

  describe('Firebase ID token revocation checks on privileged write routes', () => {
    it('rejects revoked tokens on manual feeding, schedule, calibration, and recompute routes', async () => {
      const ctx = createTestContext({ feedingEnabled: true });
      const app = createApp(ctx);

      ctx.auth.registerToken('admin-token', { uid: 'admin-1', email: 'admin@example.com' });
      await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
      await ctx.db.ref('devices/dev-01').set({
        device_id: 'dev-01',
        tank_id: 'tank-01',
        token_hash: sha256Hex('dev-secret'),
        revoked: false,
      });

      // Sanity check: valid token works before revocation
      const okFeed = await request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer admin-token')
        .send({ idempotency_key: 'before-revoke', source: 'manual' });
      expect(okFeed.status).toBe(202);
      expect(ctx.auth.lastCheckRevokedArgs.at(-1)).toBe(true);

      // Revoke user's tokens
      ctx.auth.revokeUser('admin-1');

      const revokedFeed = await request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer admin-token')
        .send({ idempotency_key: 'after-revoke', source: 'manual' });
      expect(revokedFeed.status).toBe(401);
      expect(revokedFeed.body.error.code).toBe('TOKEN_REVOKED');

      const revokedSchedule = await request(app)
        .put('/api/v1/tanks/tank-01/feeding-schedule')
        .set('Authorization', 'Bearer admin-token')
        .send({
          schedule_id: 'sched-1',
          enabled: true,
          timezone: 'Asia/Ho_Chi_Minh',
          days_of_week: [1],
          times: ['08:00'],
        });
      expect(revokedSchedule.status).toBe(401);
      expect(revokedSchedule.body.error.code).toBe('TOKEN_REVOKED');

      const revokedCal = await request(app)
        .post('/api/v1/tanks/tank-01/calibrations')
        .set('Authorization', 'Bearer admin-token')
        .send({
          sensor_type: 'ph',
          calibration_id: 'cal-1',
          calibrated_at: '2026-12-03T07:00:00Z',
          reference_points: [
            { buffer_ph: 7.0, measured_ph: 7.0 },
            { buffer_ph: 4.0, measured_ph: 4.0 },
          ],
          slope_mv_per_ph: 59.1,
          offset_mv: 0,
        });
      expect(revokedCal.status).toBe(401);
      expect(revokedCal.body.error.code).toBe('TOKEN_REVOKED');

      const revokedRecompute = await request(app)
        .post('/api/v1/tanks/tank-01/analytics/aggregates/recompute')
        .set('Authorization', 'Bearer admin-token');
      expect(revokedRecompute.status).toBe(401);
      expect(revokedRecompute.body.error.code).toBe('TOKEN_REVOKED');

      // Read route uses lightweight local verification (checkRevoked not set)
      const readLatest = await request(app)
        .get('/api/v1/tanks/tank-01/latest')
        .set('Authorization', 'Bearer admin-token');
      expect(readLatest.status).toBe(200);
      expect(ctx.auth.lastCheckRevokedArgs.at(-1)).toBeUndefined();
    });

    it('rejects disabled users on privileged write operations', async () => {
      const ctx = createTestContext({ feedingEnabled: true });
      const app = createApp(ctx);

      ctx.auth.registerToken('disabled-token', { uid: 'admin-disabled', email: 'd@example.com' });
      await ctx.db.ref('tank_members/tank-01/admin-disabled').set({ role: 'admin' });
      ctx.auth.disableUser('admin-disabled');

      const res = await request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer disabled-token')
        .send({ idempotency_key: 'disabled-try', source: 'manual' });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('USER_DISABLED');
    });
  });
});
