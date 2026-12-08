import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { FeedingRepository } from '../../src/repositories/feeding.repository';
import { DeviceRepository } from '../../src/repositories/device.repository';
import { FeedingService } from '../../src/services/feeding.service';
import { createTestContext } from '../helpers/in-memory-firebase';

describe('Feeding API (conditional P2)', () => {
  it('disables feeding endpoints by default when feedingEnabled is false', async () => {
    const ctx = createTestContext({ feedingEnabled: false });
    ctx.auth.registerToken('admin-token', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-token')
      .send({ idempotency_key: 'click-1', source: 'manual' });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('FEEDING_DISABLED');
  });

  it('handles duplicate commands, expired commands, duplicate events, and blocked status', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-token', { uid: 'admin-1' });
    ctx.auth.registerToken('viewer-token', { uid: 'viewer-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    await ctx.db.ref('tank_members/tank-01/viewer-1').set({ role: 'viewer' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    // Viewer cannot create feed command (403)
    const viewerAttempt = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer viewer-token')
      .send({ idempotency_key: 'click-1', source: 'manual' });
    expect(viewerAttempt.status).toBe(403);

    // Admin creates feed command -> 202
    const c1 = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-token')
      .send({ idempotency_key: 'click-1', source: 'manual' });
    expect(c1.status).toBe(202);
    const commandId = c1.body.command_id as string;

    // Duplicate idempotency_key -> returns same command_id with 200
    const c2 = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-token')
      .send({ idempotency_key: 'click-1', source: 'manual' });
    expect(c2.status).toBe(200);
    expect(c2.body.command_id).toBe(commandId);

    // Device polls pending commands -> gets 1 command
    const pending1 = await request(app)
      .get('/api/v1/devices/dev-01/feed-commands/pending')
      .set('Authorization', 'Bearer test-device-secret');
    expect(pending1.status).toBe(200);
    expect(pending1.body.items).toHaveLength(1);

    // Device reports blocked event -> 201, duplicate event -> 200
    const ev1 = await request(app)
      .post(`/api/v1/devices/dev-01/feed-commands/${commandId}/events`)
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        event_id: 'ev-1',
        status: 'blocked',
        reason: 'temp_out_of_range',
        reported_at: '2026-12-03T07:00:02Z',
        uptime_ms: 5000,
      });
    expect(ev1.status).toBe(201);
    expect(ev1.body.status).toBe('blocked');

    const evDup = await request(app)
      .post(`/api/v1/devices/dev-01/feed-commands/${commandId}/events`)
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        event_id: 'ev-1',
        status: 'blocked',
        reason: 'temp_out_of_range',
        reported_at: '2026-12-03T07:00:02Z',
        uptime_ms: 5000,
      });
    expect(evDup.status).toBe(200);
    expect(evDup.body.duplicate).toBe(true);

    // Create another command and advance clock past 10s TTL -> expired command not returned
    const c3 = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-token')
      .send({ idempotency_key: 'click-2', source: 'manual' });
    expect(c3.status).toBe(202);

    ctx.clock.advanceBy(11_000);
    const pendingAfterExpiry = await request(app)
      .get('/api/v1/devices/dev-01/feed-commands/pending')
      .set('Authorization', 'Bearer test-device-secret');
    expect(pendingAfterExpiry.body.items).toHaveLength(0);
  });

  it('deduplicates schedule occurrences in Asia/Ho_Chi_Minh timezone', async () => {
    // 2026-12-03T01:00:00Z == 2026-12-03 08:00 Asia/Ho_Chi_Minh (Thursday = 4)
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.clock.setIso('2026-12-03T01:00:00.000Z');
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    const feedingRepo = new FeedingRepository(ctx.db);
    const deviceRepo = new DeviceRepository(ctx.db);
    const service = new FeedingService(feedingRepo, deviceRepo, ctx.clock, true);

    await service.updateSchedule('tank-01', {
      schedule_id: 'sched-01',
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      days_of_week: [4],
      times: ['08:00'],
    });

    const first = await service.triggerScheduledFeedIfDue('tank-01');
    const second = await service.triggerScheduledFeedIfDue('tank-01');

    expect(first).not.toBeNull();
    expect(first?.source).toBe('schedule');
    expect(second).toBeNull();
  });

  it('does not trigger schedule when not due or after missed window', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    // 2026-12-03T00:59:00Z == 07:59 Asia/Ho_Chi_Minh (Thursday = 4)
    ctx.clock.setIso('2026-12-03T00:59:00.000Z');
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    const service = new FeedingService(
      new FeedingRepository(ctx.db),
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );

    await service.updateSchedule('tank-01', {
      schedule_id: 'sched-01',
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      days_of_week: [4],
      times: ['08:00'],
    });

    expect(await service.triggerScheduledFeedIfDue('tank-01')).toBeNull();

    // Advance to 08:05 Asia/Ho_Chi_Minh (missed 08:00) -> must not backfill
    ctx.clock.advanceBy(6 * 60_000);
    expect(await service.triggerScheduledFeedIfDue('tank-01')).toBeNull();
  });

  it('recovers schedule occurrence if command creation fails transiently', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.clock.setIso('2026-12-03T01:00:00.000Z'); // 08:00 Asia/Ho_Chi_Minh
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    const service = new FeedingService(
      new FeedingRepository(ctx.db),
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );

    await service.updateSchedule('tank-01', {
      schedule_id: 'sched-01',
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      days_of_week: [4],
      times: ['08:00'],
    });

    // Simulate failure when createCommand looks up device (after occurrence claim)
    const origGet = ctx.db.ref.bind(ctx.db);
    let failDevicesOnce = true;
    ctx.db.ref = (path = '') => {
      if (path === 'devices' && failDevicesOnce) {
        failDevicesOnce = false;
        ctx.db.failNextOperation('Transient RTDB error');
      }
      return origGet(path);
    };

    await expect(service.triggerScheduledFeedIfDue('tank-01')).rejects.toThrow(
      'Transient RTDB error',
    );

    // Retry within same minute succeeds and creates exactly one command
    const retried = await service.triggerScheduledFeedIfDue('tank-01');
    expect(retried).not.toBeNull();
    expect(retried?.source).toBe('schedule');

    // Subsequent call in same minute is deduplicated
    expect(await service.triggerScheduledFeedIfDue('tank-01')).toBeNull();
  });

  it('handles concurrent idempotent commands and prevents out-of-order event regression', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-token', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer admin-token')
        .send({ idempotency_key: 'concurrent-click', source: 'manual' }),
      request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer admin-token')
        .send({ idempotency_key: 'concurrent-click', source: 'manual' }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 202]);
    expect(r1.body.command_id).toBe(r2.body.command_id);

    const commandId = r1.body.command_id as string;

    // Out-of-order: completed arrives first
    const evCompleted = await request(app)
      .post(`/api/v1/devices/dev-01/feed-commands/${commandId}/events`)
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        event_id: 'ev-done',
        status: 'completed',
        reason: null,
        reported_at: '2026-12-03T07:00:03Z',
        uptime_ms: 6000,
      });
    expect(evCompleted.status).toBe(201);
    expect(evCompleted.body.status).toBe('completed');

    // Delayed accepted arrives later -> must NOT regress command status
    const evAccepted = await request(app)
      .post(`/api/v1/devices/dev-01/feed-commands/${commandId}/events`)
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        event_id: 'ev-acc',
        status: 'accepted',
        reason: null,
        reported_at: '2026-12-03T07:00:01Z',
        uptime_ms: 4000,
      });
    expect(evAccepted.status).toBe(201);
    expect(evAccepted.body.status).toBe('completed');

    // Duplicate event_id with different payload -> 409 EVENT_ID_CONFLICT
    const evConflict = await request(app)
      .post(`/api/v1/devices/dev-01/feed-commands/${commandId}/events`)
      .set('Authorization', 'Bearer test-device-secret')
      .send({
        event_id: 'ev-done',
        status: 'failed',
        reason: 'servo_error',
        reported_at: '2026-12-03T07:00:04Z',
        uptime_ms: 7000,
      });
    expect(evConflict.status).toBe(409);
    expect(evConflict.body.error.code).toBe('EVENT_ID_CONFLICT');
  });

  it('interleaves concurrent command creation with device polling and recovers from reservation write failure', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-token', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    // Interleave two concurrent command creations with device polling
    const [c1, c2, pollDuring] = await Promise.all([
      request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer admin-token')
        .send({ idempotency_key: 'interleaved-key', source: 'manual' }),
      request(app)
        .post('/api/v1/tanks/tank-01/feed-commands')
        .set('Authorization', 'Bearer admin-token')
        .send({ idempotency_key: 'interleaved-key', source: 'manual' }),
      request(app)
        .get('/api/v1/devices/dev-01/feed-commands/pending')
        .set('Authorization', 'Bearer test-device-secret'),
    ]);

    expect([c1.status, c2.status].sort()).toEqual([200, 202]);
    expect(c1.body.command_id).toBe(c2.body.command_id);
    expect(pollDuring.status).toBe(200);
    expect(pollDuring.body.items.length).toBeLessThanOrEqual(1);
    if (pollDuring.body.items.length === 1) {
      expect(pollDuring.body.items[0].command_id).toBe(c1.body.command_id);
    }

    // Simulate failure between reservation and writing feed_commands, then retry
    const origRef = ctx.db.ref.bind(ctx.db);
    let failNextCmdWrite = true;
    ctx.db.ref = (path = '') => {
      if (path.startsWith('tanks/tank-01/feed_commands/') && failNextCmdWrite) {
        failNextCmdWrite = false;
        ctx.db.failNextOperation('Simulated command write failure');
      }
      return origRef(path);
    };

    const failedAttempt = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-token')
      .send({ idempotency_key: 'retry-after-fail', source: 'manual' });
    expect(failedAttempt.status).toBe(500);

    // Device must not see any partial command
    const pollAfterFail = await request(app)
      .get('/api/v1/devices/dev-01/feed-commands/pending')
      .set('Authorization', 'Bearer test-device-secret');
    expect(
      pollAfterFail.body.items.filter(
        (i: { command_id: string }) => i.command_id !== c1.body.command_id,
      ),
    ).toHaveLength(0);

    // Retry with same idempotency_key recovers and creates exactly one command
    const retryAttempt = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-token')
      .send({ idempotency_key: 'retry-after-fail', source: 'manual' });
    expect(retryAttempt.status).toBe(202);
  });

  it('repairs command status when retrying an event whose prior command update failed', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.auth.registerToken('admin-token', { uid: 'admin-1' });
    await ctx.db.ref('tank_members/tank-01/admin-1').set({ role: 'admin' });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });
    const app = createApp(ctx);

    const created = await request(app)
      .post('/api/v1/tanks/tank-01/feed-commands')
      .set('Authorization', 'Bearer admin-token')
      .send({ idempotency_key: 'repair-key', source: 'manual' });
    const commandId = created.body.command_id as string;

    // Force failure on feed_commands transaction right after feed_events is persisted
    const origRef = ctx.db.ref.bind(ctx.db);
    let failCmdUpdateOnce = true;
    ctx.db.ref = (path = '') => {
      const ref = origRef(path);
      if (path === `tanks/tank-01/feed_commands/${commandId}` && failCmdUpdateOnce) {
        const origTx = ref.transaction.bind(ref);
        ref.transaction = async (updater) => {
          if (failCmdUpdateOnce) {
            failCmdUpdateOnce = false;
            throw new Error('Simulated command update failure');
          }
          return origTx(updater);
        };
      }
      return ref;
    };

    const eventBody = {
      event_id: 'ev-repair-1',
      status: 'completed',
      reason: null,
      reported_at: '2026-12-03T07:00:02Z',
      uptime_ms: 5000,
    };

    const first = await request(app)
      .post(`/api/v1/devices/dev-01/feed-commands/${commandId}/events`)
      .set('Authorization', 'Bearer test-device-secret')
      .send(eventBody);
    expect(first.status).toBe(500);

    // Retry same event -> reconciles and updates command to completed!
    const retry = await request(app)
      .post(`/api/v1/devices/dev-01/feed-commands/${commandId}/events`)
      .set('Authorization', 'Bearer test-device-secret')
      .send(eventBody);
    expect(retry.status).toBe(200);
    expect(retry.body.status).toBe('completed');

    const cmdCheck = await request(app)
      .get(`/api/v1/tanks/tank-01/feed-commands/${commandId}`)
      .set('Authorization', 'Bearer admin-token');
    expect(cmdCheck.body.status).toBe('completed');
  });

  it('handles midnight in Asia/Ho_Chi_Minh and isolates per-tank errors in triggerAllDueSchedules', async () => {
    // 2026-12-03T17:00:00Z == 2026-12-04 00:00 Asia/Ho_Chi_Minh (Friday = 5)
    const ctx = createTestContext({ feedingEnabled: true });
    ctx.clock.setIso('2026-12-03T17:00:00.000Z');
    // tank-01 has NO device mapped -> will fail, but tank-02 MUST still be processed!
    await ctx.db.ref('devices/dev-02').set({ device_id: 'dev-02', tank_id: 'tank-02' });

    const service = new FeedingService(
      new FeedingRepository(ctx.db),
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );

    await service.updateSchedule('tank-01', {
      schedule_id: 'sched-01',
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      days_of_week: [5],
      times: ['00:00'],
    });
    await service.updateSchedule('tank-02', {
      schedule_id: 'sched-02',
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      days_of_week: [5],
      times: ['00:00'],
    });

    const errors: string[] = [];
    const created = await service.triggerAllDueSchedules((tankId) => {
      errors.push(tankId);
    });

    expect(errors).toEqual(['tank-01']);
    expect(created).toHaveLength(1);
    expect(created[0]?.tank_id).toBe('tank-02');
  });
});
