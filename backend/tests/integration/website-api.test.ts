import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { createTestContext } from '../helpers/in-memory-firebase';

function makeReading(id: string, measuredAt: string | null = '2026-12-03T07:00:00Z') {
  return {
    schema_version: 1,
    message_id: id,
    device_id: 'dev-01',
    tank_id: 'tank-01',
    uptime_ms: 1000,
    measured_at: measuredAt,
    temperature: { value: 26.2, unit: 'degC', status: 'ok', error_code: null },
    ph: { value: 7.1, unit: 'pH', status: 'ok', error_code: null, calibration_id: null },
  };
}

describe('Website API (/api/v1/tanks/:tank_id/* and /api/v1/health)', () => {
  it('returns health status without sensitive fields', async () => {
    const ctx = createTestContext();
    const app = createApp(ctx);
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ok',
      service: 'elevated-backend',
      timestamp: '2026-12-03T07:00:00.000Z',
    });
  });

  it('computes device_online (45s) and is_stale (30s) dynamically with fake clock', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('user-token', { uid: 'u1' });
    await ctx.db.ref('tank_members/tank-01/u1').set(true);
    const app = createApp(ctx);

    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeReading('m1'));

    // At T+0s: online=true, is_stale=false
    const r0 = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-token');
    expect(r0.status).toBe(200);
    expect(r0.body.device_online).toBe(true);
    expect(r0.body.temperature.is_stale).toBe(false);
    expect(r0.body.ph.is_stale).toBe(false);

    // At T+31s: device_online=true (<=45s), is_stale=true (>30s)
    ctx.clock.advanceBy(31_000);
    const r31 = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-token');
    expect(r31.body.device_online).toBe(true);
    expect(r31.body.temperature.is_stale).toBe(true);
    expect(r31.body.ph.is_stale).toBe(true);

    // At T+46s: device_online=false (>45s)
    ctx.clock.advanceBy(15_000);
    const r46 = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-token');
    expect(r46.body.device_online).toBe(false);
  });

  it('returns 401 when unauthenticated and 403 when user lacks tank access', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('outsider-token', { uid: 'outsider' });
    const app = createApp(ctx);

    const noAuth = await request(app).get('/api/v1/tanks/tank-01/latest');
    expect(noAuth.status).toBe(401);

    const forbidden = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer outsider-token');
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });

  it('paginates history cleanly without duplicates or missed records on identical timestamps', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('viewer-token', { uid: 'viewer-1' });
    await ctx.db.ref('tank_members/tank-01/viewer-1').set({ role: 'viewer' });
    const app = createApp(ctx);

    // Two readings at identical received_at (T+0) and three more at T+1s
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeReading('msg-b'));
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeReading('msg-a'));

    ctx.clock.advanceBy(1_000);
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeReading('msg-c', '2026-12-03T07:00:01Z'));
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeReading('msg-d', '2026-12-03T07:00:01Z'));
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeReading('msg-e', '2026-12-03T07:00:01Z'));

    const page1 = await request(app)
      .get('/api/v1/tanks/tank-01/readings?limit=2')
      .set('Authorization', 'Bearer viewer-token');
    expect(page1.status).toBe(200);
    expect(page1.body.items.map((i: { message_id: string }) => i.message_id)).toEqual([
      'msg-a',
      'msg-b',
    ]);
    expect(page1.body.next_cursor).toBeTruthy();

    const page2 = await request(app)
      .get(`/api/v1/tanks/tank-01/readings?limit=2&cursor=${page1.body.next_cursor}`)
      .set('Authorization', 'Bearer viewer-token');
    expect(page2.body.items.map((i: { message_id: string }) => i.message_id)).toEqual([
      'msg-c',
      'msg-d',
    ]);
    expect(page2.body.next_cursor).toBeTruthy();

    const page3 = await request(app)
      .get(`/api/v1/tanks/tank-01/readings?limit=2&cursor=${page2.body.next_cursor}`)
      .set('Authorization', 'Bearer viewer-token');
    expect(page3.body.items.map((i: { message_id: string }) => i.message_id)).toEqual(['msg-e']);
    expect(page3.body.next_cursor).toBeNull();
  });

  it('deduplicates repeated sensor error alerts and resolves them on recovery', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('user-token', { uid: 'u1' });
    await ctx.db.ref('tank_members/tank-01/u1').set(true);
    const app = createApp(ctx);

    const errReading = (id: string) => ({
      ...makeReading(id),
      ph: { value: null, unit: 'pH', status: 'error', error_code: 'READ_TIMEOUT' },
    });

    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(errReading('err-1'));
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(errReading('err-2'));

    const activeAlerts = await request(app)
      .get('/api/v1/tanks/tank-01/alerts')
      .set('Authorization', 'Bearer user-token');
    expect(activeAlerts.status).toBe(200);
    expect(activeAlerts.body.items).toHaveLength(1);
    expect(activeAlerts.body.items[0].status).toBe('active');
    expect(activeAlerts.body.items[0].type).toBe('sensor_read_timeout');

    // Recover pH sensor
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(makeReading('ok-1'));

    const resolvedAlerts = await request(app)
      .get('/api/v1/tanks/tank-01/alerts')
      .set('Authorization', 'Bearer user-token');
    expect(resolvedAlerts.body.items).toHaveLength(1);
    expect(resolvedAlerts.body.items[0].status).toBe('resolved');
    expect(resolvedAlerts.body.items[0].resolved_at).toBeTruthy();
  });
});
