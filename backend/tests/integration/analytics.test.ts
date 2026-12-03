import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { createTestContext } from '../helpers/in-memory-firebase';

describe('Analytics & Data Quality API', () => {
  it('returns null stats for buckets with no valid samples and avoids double-counting on recompute', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('admin-token', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    const app = createApp(ctx);

    // Send 2 readings in 07:00 bucket: both ph=error, temp=ok
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        schema_version: 1,
        message_id: 'm1',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        uptime_ms: 1000,
        measured_at: '2026-12-03T07:00:10Z',
        temperature: { value: 26.0, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: null, unit: 'pH', status: 'error', error_code: 'READ_TIMEOUT' },
      });

    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        schema_version: 1,
        message_id: 'm2',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        uptime_ms: 16000,
        measured_at: '2026-12-03T07:00:25Z',
        temperature: { value: 26.4, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: null, unit: 'pH', status: 'missing', error_code: 'SENSOR_NOT_CONFIGURED' },
      });

    // Recompute twice to ensure idempotency (no double-counting)
    await request(app)
      .post('/api/v1/tanks/tank-01/analytics/aggregates/recompute')
      .set('Authorization', 'Bearer admin-token');
    const recompute2 = await request(app)
      .post('/api/v1/tanks/tank-01/analytics/aggregates/recompute')
      .set('Authorization', 'Bearer admin-token');

    expect(recompute2.status).toBe(200);
    expect(recompute2.body.items).toHaveLength(1);
    const bucket = recompute2.body.items[0];
    expect(bucket.bucket_start).toBe('2026-12-03T07:00:00Z');
    expect(bucket.temperature).toEqual({
      valid_count: 2,
      error_count: 0,
      missing_count: 0,
      avg: 26.2,
      min: 26.0,
      max: 26.4,
    });
    expect(bucket.ph).toEqual({
      valid_count: 0,
      error_count: 1,
      missing_count: 1,
      avg: null,
      min: null,
      max: null,
    });
  });

  it('flags pH readings as uncalibrated when calibration deviation > 0.1 pH and exports CSV', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('admin-token', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    const app = createApp(ctx);

    const calRes = await request(app)
      .post('/api/v1/tanks/tank-01/calibrations')
      .set('Authorization', 'Bearer admin-token')
      .send({
        calibration_id: 'ph-cal-bad',
        device_id: 'dev-01',
        standard_ph: 7.0,
        measured_ph: 7.25,
      });
    expect(calRes.status).toBe(201);
    expect(calRes.body.is_valid).toBe(false);

    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        schema_version: 1,
        message_id: 'm-uncal',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        uptime_ms: 1000,
        measured_at: '2026-12-03T07:00:10Z',
        temperature: { value: 26.2, unit: 'degC', status: 'ok', error_code: null },
        ph: {
          value: 7.2,
          unit: 'pH',
          status: 'ok',
          error_code: null,
          calibration_id: 'ph-cal-bad',
        },
      });

    const csvRes = await request(app)
      .get('/api/v1/tanks/tank-01/analytics/aggregates?format=csv')
      .set('Authorization', 'Bearer admin-token');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('2026-12-03T07:00:00Z,1,0,0,26.2,26.2,26.2,0,1,0,,,');
  });
});
