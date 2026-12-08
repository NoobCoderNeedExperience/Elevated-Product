import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { createTestContext } from '../helpers/in-memory-firebase';

describe('Regression & Security Fixes', () => {
  it('blocks manual HTTP clients from impersonating source=schedule', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-1', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-1')
      .send({ idempotency_key: 'spoof-1', source: 'schedule' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_FEED_COMMAND');
  });

  it('rejects telemetry with measured_at more than 60s in the future', async () => {
    const ctx = createTestContext();
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        schema_version: 1,
        message_id: 'future-1',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        uptime_ms: 1000,
        measured_at: '2026-12-03T07:05:00Z',
        temperature: { value: 26.2, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: 7.1, unit: 'pH', status: 'ok', error_code: null },
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_READING');
  });

  it('caps freshness at received_at so minor future measured_at (<=60s) cannot extend is_stale', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('viewer-1', { uid: 'v1' });
    await ctx.db.ref('tank_members/tank-01/v1').set({ role: 'viewer' });
    const app = createApp(ctx);

    // measured_at is 45s in the future (within 60s skew tolerance)
    const futureMeasuredAt = new Date(ctx.clock.now() + 45_000).toISOString();
    const postRes = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        schema_version: 1,
        message_id: 'skew-45s',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        uptime_ms: 1000,
        measured_at: futureMeasuredAt,
        temperature: { value: 26.2, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: 7.1, unit: 'pH', status: 'ok', error_code: null },
      });
    expect(postRes.status).toBe(201);

    // Advance 31s past received_at -> must be stale even though measured_at was +45s
    ctx.clock.advanceBy(31_000);
    const latest = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer viewer-1');
    expect(latest.status).toBe(200);
    expect(latest.body.temperature.is_stale).toBe(true);
    expect(latest.body.ph.is_stale).toBe(true);
  });

  it('paginates GET /api/v1/tanks/:tank_id/feed-commands and propagates x-request-id', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('viewer-1', { uid: 'v1' });
    ctx.auth.registerToken('admin-1', { uid: 'a1' });
    await ctx.db.ref('tank_members/tank-01/v1').set({ role: 'viewer' });
    await ctx.db.ref('tank_members/tank-01/a1').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-1')
      .send({ idempotency_key: 'k1', source: 'manual' });
    ctx.clock.advanceBy(1_000);
    await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-1')
      .send({ idempotency_key: 'k2', source: 'manual' });

    const page1 = await request(app)
      .get('/api/v1/tanks/tank-01/feed-commands?limit=1')
      .set('Authorization', 'Bearer viewer-1')
      .set('x-request-id', 'req-trace-123');
    expect(page1.status).toBe(200);
    expect(page1.headers['x-request-id']).toBe('req-trace-123');
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.next_cursor).toBeTruthy();

    const page2 = await request(app)
      .get(`/api/v1/tanks/tank-01/feed-commands?limit=1&cursor=${page1.body.next_cursor}`)
      .set('Authorization', 'Bearer viewer-1');
    expect(page2.status).toBe(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].command_id).not.toBe(page1.body.items[0].command_id);
    expect(page2.body.next_cursor).toBeNull();
  });
});
