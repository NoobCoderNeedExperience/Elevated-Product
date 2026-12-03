import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { DeviceRepository } from '../../src/repositories/device.repository';
import { FeedingRepository } from '../../src/repositories/feeding.repository';
import { FeedingScheduler } from '../../src/services/feeding-scheduler.service';
import { FeedingService } from '../../src/services/feeding.service';
import { runRetentionCleanup } from '../../src/services/retention.service';
import { createLogger } from '../../src/utils/logger';
import { sha256Hex } from '../../src/utils/rtdb';
import { createTestContext } from '../helpers/in-memory-firebase';

describe('E2E Acceptance Scenarios (A - J)', () => {
  it('Scenario A — Telemetry pipeline: ingest, latest, history, and idempotent retry', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('user-1', { uid: 'u1' });
    await ctx.db.ref('tank_members/tank-01/u1').set({ role: 'viewer' });
    const app = createApp(ctx);

    const payload = {
      schema_version: 1,
      message_id: 'e2e-a-1',
      device_id: 'dev-01',
      tank_id: 'tank-01',
      uptime_ms: 15000,
      measured_at: '2026-12-03T07:00:00Z',
      temperature: { value: 26.2, unit: 'degC', status: 'ok', error_code: null },
      ph: { value: 7.1, unit: 'pH', status: 'ok', error_code: null, calibration_id: 'ph-cal-01' },
    };

    const post1 = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(payload);
    expect(post1.status).toBe(201);

    const latest = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-1');
    expect(latest.status).toBe(200);
    expect(latest.body.device_online).toBe(true);
    expect(latest.body.temperature.value).toBe(26.2);
    expect(latest.body.ph.value).toBe(7.1);

    const history = await request(app)
      .get('/api/v1/tanks/tank-01/readings')
      .set('Authorization', 'Bearer user-1');
    expect(history.status).toBe(200);
    expect(history.body.items).toHaveLength(1);
    expect(history.body.items[0].message_id).toBe('e2e-a-1');

    const post2 = await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send(payload);
    expect(post2.status).toBe(200);
    expect(post2.body.duplicate).toBe(true);

    const historyAfter = await request(app)
      .get('/api/v1/tanks/tank-01/readings')
      .set('Authorization', 'Bearer user-1');
    expect(historyAfter.body.items).toHaveLength(1);
  });

  it('Scenario B — Sensor failure, stale threshold (30s), offline threshold (45s), and recovery', async () => {
    const ctx = createTestContext();
    ctx.auth.registerToken('user-1', { uid: 'u1' });
    await ctx.db.ref('tank_members/tank-01/u1').set({ role: 'viewer' });
    const app = createApp(ctx);

    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        schema_version: 1,
        message_id: 'e2e-b-1',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        uptime_ms: 1000,
        measured_at: ctx.clock.nowIso(),
        temperature: { value: 25.8, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: null, unit: 'pH', status: 'error', error_code: 'READ_TIMEOUT' },
      });

    const r0 = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-1');
    expect(r0.body.temperature.value).toBe(25.8);
    expect(r0.body.temperature.is_stale).toBe(false);
    expect(r0.body.ph.value).toBeNull();
    expect(r0.body.ph.status).toBe('error');
    expect(r0.body.ph.is_stale).toBe(true);
    expect(r0.body.device_online).toBe(true);

    ctx.clock.advanceBy(31_000);
    const r31 = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-1');
    expect(r31.body.temperature.is_stale).toBe(true);
    expect(r31.body.device_online).toBe(true);

    ctx.clock.advanceBy(15_000);
    const r46 = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-1');
    expect(r46.body.device_online).toBe(false);

    // Recovery
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        schema_version: 1,
        message_id: 'e2e-b-2',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        uptime_ms: 47000,
        measured_at: ctx.clock.nowIso(),
        temperature: { value: 26.0, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: 7.2, unit: 'pH', status: 'ok', error_code: null },
      });

    const rRec = await request(app)
      .get('/api/v1/tanks/tank-01/latest')
      .set('Authorization', 'Bearer user-1');
    expect(rRec.body.device_online).toBe(true);
    expect(rRec.body.temperature.is_stale).toBe(false);
    expect(rRec.body.ph.is_stale).toBe(false);
    expect(rRec.body.ph.value).toBe(7.2);
  });

  it('Scenario C — Manual feeding lifecycle: 202, poll, accepted, completed, idempotent repeat', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-1', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    const createRes = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-1')
      .send({ idempotency_key: 'e2e-c-key', source: 'manual' });
    expect(createRes.status).toBe(202);
    expect(createRes.body.status).toBe('pending');
    const commandId = createRes.body.command_id as string;

    const pollRes = await request(app)
      .get('/api/v1/devices/dev-01/feed-commands/pending')
      .set('Authorization', 'Bearer test-device-secret');
    expect(pollRes.status).toBe(200);
    expect(pollRes.body.items).toHaveLength(1);
    expect(pollRes.body.items[0].command_id).toBe(commandId);

    const accRes = await request(app)
      .post(`/api/v1/devices/dev-01/feed-commands/${commandId}/events`)
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        event_id: 'ev-acc',
        status: 'accepted',
        reason: null,
        reported_at: ctx.clock.nowIso(),
        uptime_ms: 2000,
      });
    expect(accRes.status).toBe(201);
    expect(accRes.body.status).toBe('accepted');

    const compRes = await request(app)
      .post(`/api/v1/devices/dev-01/feed-commands/${commandId}/events`)
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        event_id: 'ev-comp',
        status: 'completed',
        reason: null,
        reported_at: ctx.clock.nowIso(),
        uptime_ms: 4000,
      });
    expect(compRes.status).toBe(201);
    expect(compRes.body.status).toBe('completed');

    const statusRes = await request(app)
      .get(`/api/v1/tanks/tank-01/feed-commands/${commandId}`)
      .set('Authorization', 'Bearer admin-1');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.status).toBe('completed');

    const repeatRes = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-1')
      .send({ idempotency_key: 'e2e-c-key', source: 'manual' });
    expect(repeatRes.status).toBe(200);
    expect(repeatRes.body.command_id).toBe(commandId);
  });

  it('Scenario D — Feeding blocked & servo failure outcomes', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-1', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    const reasons = [
      { key: 'b-low', status: 'blocked', reason: 'temp_out_of_range' },
      { key: 'b-high', status: 'blocked', reason: 'temp_out_of_range' },
      { key: 'b-inv', status: 'blocked', reason: 'sensor_invalid' },
      { key: 'b-stale', status: 'blocked', reason: 'temp_stale' },
      { key: 'b-cool', status: 'blocked', reason: 'feed_cooldown' },
      { key: 'f-servo', status: 'failed', reason: 'servo_error' },
    ] as const;

    for (const item of reasons) {
      const created = await request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer admin-1')
        .send({ idempotency_key: item.key, source: 'manual' });
      const cmdId = created.body.command_id as string;

      const ev = await request(app)
        .post(`/api/v1/devices/dev-01/feed-commands/${cmdId}/events`)
        .set('Authorization', 'Bearer test-device-secret')
        .send({
          event_id: `ev-${item.key}`,
          status: item.status,
          reason: item.reason,
          reported_at: ctx.clock.nowIso(),
          uptime_ms: 1000,
        });
      expect(ev.status).toBe(201);

      const getRes = await request(app)
        .get(`/api/v1/tanks/tank-01/feed-commands/${cmdId}`)
        .set('Authorization', 'Bearer admin-1');
      expect(getRes.body.status).toBe(item.status);
      expect(getRes.body.reason).toBe(item.reason);
    }
  });

  it('Scenario E — Expired commands are never returned on poll or reconnect', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-1', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    const app = createApp(ctx);

    await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-1')
      .send({ idempotency_key: 'e2e-e-key', source: 'manual' });

    ctx.clock.advanceBy(10_001);

    const poll1 = await request(app)
      .get('/api/v1/devices/dev-01/feed-commands/pending')
      .set('Authorization', 'Bearer test-device-secret');
    expect(poll1.status).toBe(200);
    expect(poll1.body.items).toHaveLength(0);

    ctx.clock.advanceBy(5_000);
    const pollReconnect = await request(app)
      .get('/api/v1/devices/dev-01/feed-commands/pending')
      .set('Authorization', 'Bearer test-device-secret');
    expect(pollReconnect.body.items).toHaveLength(0);
  });

  it('Scenario F — Scheduled feeding: idempotent across concurrent workers and restart', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.clock.advanceBy(18 * 3600_000); // 2026-12-04T01:00:00Z = 08:00 Asia/Ho_Chi_Minh
    ctx.auth.registerToken('admin-1', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    await request(app)
      .put('/api/v1/tanks/tank-01/feeding-schedule')
      .set('Authorization', 'Bearer admin-1')
      .send({
        schedule_id: 'sched-e2e',
        enabled: true,
        timezone: 'Asia/Ho_Chi_Minh',
        days_of_week: [1, 2, 3, 4, 5, 6, 7],
        times: ['08:00'],
      });

    const service1 = new FeedingService(
      new FeedingRepository(ctx.db),
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );
    const service2 = new FeedingService(
      new FeedingRepository(ctx.db),
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );
    const scheduler1 = new FeedingScheduler(service1, createLogger('silent'));
    const scheduler2 = new FeedingScheduler(service2, createLogger('silent'));

    await Promise.all([scheduler1.tick(), scheduler2.tick()]);

    // Simulated restart with fresh app & scheduler
    const restartedApp = createApp(ctx);
    const schedulerRestarted = new FeedingScheduler(
      new FeedingService(
        new FeedingRepository(ctx.db),
        new DeviceRepository(ctx.db),
        ctx.clock,
        true,
      ),
      createLogger('silent'),
    );
    await schedulerRestarted.tick();

    const pending = await request(restartedApp)
      .get('/api/v1/devices/dev-01/feed-commands/pending')
      .set('Authorization', 'Bearer test-device-secret');
    expect(pending.body.items).toHaveLength(1);
    expect(pending.body.items[0].source).toBe('schedule');
  });

  it('Scenario G — Security isolation across tanks and devices', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('user-a', { uid: 'ua' });
    await ctx.db.ref('tank_members/tank-01/ua').set({ role: 'admin' });
    await ctx.db.ref('tank_members/tank-02/ub').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-02').set({
      device_id: 'dev-02',
      tank_id: 'tank-02',
      token_hash: sha256Hex('dev-02-secret'),
      revoked: false,
    });
    const app = createApp(ctx);

    // User A cannot access, feed, or schedule tank-02
    expect(
      (await request(app).get('/api/v1/tanks/tank-02/latest').set('Authorization', 'Bearer user-a'))
        .status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/tanks/tank-02/feed-commands')
          .set('Authorization', 'Bearer user-a')
          .send({ idempotency_key: 'x1', source: 'manual' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .put('/api/v1/tanks/tank-02/feeding-schedule')
          .set('Authorization', 'Bearer user-a')
          .send({
            schedule_id: 's2',
            enabled: true,
            timezone: 'Asia/Ho_Chi_Minh',
            days_of_week: [1],
            times: ['08:00'],
          })
      ).status,
    ).toBe(403);

    // Device A cannot post telemetry or poll commands for dev-02
    expect(
      (
        await request(app)
          .post('/api/v1/devices/dev-02/readings')
          .set('Authorization', 'Bearer test-device-secret')
          .send({
            schema_version: 1,
            message_id: 'm-iso',
            device_id: 'dev-02',
            tank_id: 'tank-02',
            uptime_ms: 1000,
            measured_at: '2026-12-03T07:00:00Z',
            temperature: { value: 26, unit: 'degC', status: 'ok', error_code: null },
            ph: { value: 7, unit: 'pH', status: 'ok', error_code: null },
          })
      ).status,
    ).toBe(401);

    expect(
      (
        await request(app)
          .get('/api/v1/devices/dev-02/feed-commands/pending')
          .set('Authorization', 'Bearer test-device-secret')
      ).status,
    ).toBe(401);
  });

  it('Scenario H — Concurrency and idempotency key conflict handling', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-1', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer admin-1')
        .send({ idempotency_key: 'conc-key', source: 'manual' }),
      request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer admin-1')
        .send({ idempotency_key: 'conc-key', source: 'manual' }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 202]);
    expect(r1.body.command_id).toBe(r2.body.command_id);

    // Same idempotency_key used internally with different source -> 409 conflict
    const feedingService = new FeedingService(
      new FeedingRepository(ctx.db),
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );
    await expect(
      feedingService.createCommand('tank-01', {
        idempotency_key: 'conc-key',
        source: 'schedule',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('Scenario I — Analytics pipeline: quality flags, 1-min UTC aggregation, and CSV exports', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-1', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    await request(app)
      .post('/api/v1/tanks/tank-01/calibrations')
      .set('Authorization', 'Bearer admin-1')
      .send({
        calibration_id: 'cal-bad',
        device_id: 'dev-01',
        standard_ph: 7.0,
        measured_ph: 7.2,
      });

    // Valid temp, uncalibrated pH
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        schema_version: 1,
        message_id: 'a-1',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        uptime_ms: 1000,
        measured_at: '2026-12-03T07:00:10Z',
        temperature: { value: 26.0, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: 7.2, unit: 'pH', status: 'ok', error_code: null, calibration_id: 'cal-bad' },
      });

    // Unsynchronized reading
    await request(app)
      .post('/api/v1/devices/dev-01/readings')
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        schema_version: 1,
        message_id: 'a-2',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        uptime_ms: 2000,
        measured_at: null,
        temperature: { value: 27.0, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: null, unit: 'pH', status: 'missing', error_code: 'SENSOR_NOT_CONFIGURED' },
      });

    await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-1')
      .send({ idempotency_key: 'a-feed', source: 'manual' });

    const aggCsv = await request(app)
      .get('/api/v1/tanks/tank-01/analytics/aggregates?format=csv')
      .set('Authorization', 'Bearer admin-1');
    expect(aggCsv.status).toBe(200);
    expect(aggCsv.text).toContain('2026-12-03T07:00:00Z,1,0,0,26,26,26,0,1,0,,,');

    const readingsCsv = await request(app)
      .get('/api/v1/tanks/tank-01/analytics/readings?format=csv')
      .set('Authorization', 'Bearer admin-1');
    expect(readingsCsv.status).toBe(200);
    expect(readingsCsv.text).toContain('a-1');
    expect(readingsCsv.text).toContain('uncalibrated');
    expect(readingsCsv.text).toContain('time_unverified|missing');

    const feedCsv = await request(app)
      .get('/api/v1/tanks/tank-01/analytics/feed-events?format=csv')
      .set('Authorization', 'Bearer admin-1');
    expect(feedCsv.status).toBe(200);
    expect(feedCsv.text).toContain('tank_id,command_id,source');
    expect(feedCsv.text).toContain('manual');
  });

  it('Scenario J — 12-month retention cleanup & restart recovery', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-1', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });

    // Old reading (> 12 months) and recent reading (< 12 months)
    await ctx.db.ref('tanks/tank-01/readings/old-r').set({
      message_id: 'old-r',
      device_id: 'dev-01',
      tank_id: 'tank-01',
      received_at: '2025-11-01T00:00:00.000Z',
      temperature: { value: 25, unit: 'degC', status: 'ok' },
      ph: { value: 7, unit: 'pH', status: 'ok' },
    });
    await ctx.db.ref('tanks/tank-01/readings/new-r').set({
      message_id: 'new-r',
      device_id: 'dev-01',
      tank_id: 'tank-01',
      received_at: '2026-11-01T00:00:00.000Z',
      temperature: { value: 26, unit: 'degC', status: 'ok' },
      ph: { value: 7.1, unit: 'pH', status: 'ok' },
    });
    await ctx.db.ref('aggregates/tank-01/2025-11-01T00-00-00Z').set({
      bucket_start: '2025-11-01T00:00:00Z',
      temperature: { valid_count: 1, error_count: 0, missing_count: 0, avg: 25, min: 25, max: 25 },
      ph: { valid_count: 1, error_count: 0, missing_count: 0, avg: 7, min: 7, max: 7 },
    });

    const dryRun = await runRetentionCleanup(ctx.db, ctx.clock, { dryRun: true });
    expect(dryRun.totals.readings_expired).toBe(1);

    const exec = await runRetentionCleanup(ctx.db, ctx.clock, { dryRun: false });
    expect(exec.totals.readings_expired).toBe(1);

    // Restarted app can still read preserved aggregate and recent reading
    const restartedApp = createApp(ctx);
    const readings = await request(restartedApp)
      .get('/api/v1/tanks/tank-01/readings')
      .set('Authorization', 'Bearer admin-1');
    expect(readings.body.items).toHaveLength(1);
    expect(readings.body.items[0].message_id).toBe('new-r');

    const aggs = await request(restartedApp)
      .get('/api/v1/tanks/tank-01/analytics/aggregates')
      .set('Authorization', 'Bearer admin-1');
    expect(aggs.body.items).toHaveLength(1);
  });
});
