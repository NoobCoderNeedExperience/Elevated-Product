import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { DeviceRepository } from '../../src/repositories/device.repository';
import { FeedingRepository } from '../../src/repositories/feeding.repository';
import { FeedingScheduler } from '../../src/services/feeding-scheduler.service';
import { FeedingService } from '../../src/services/feeding.service';
import { createLogger } from '../../src/utils/logger';
import { sha256Hex } from '../../src/utils/rtdb';
import { FakeClock } from '../helpers/in-memory-firebase';
import {
  clearEmulatorData,
  createEmulatorUserAndToken,
  getEmulatorEnv,
  getEmulatorFirebase,
  resetFirebaseApps,
  startTestServer,
} from './setup';

describe('Emulator — Real HTTP End-to-End Workflows (A - H)', () => {
  beforeEach(async () => {
    await clearEmulatorData();
  });

  afterAll(async () => {
    await resetFirebaseApps();
  });

  it('Workflows A-G: telemetry, sensor failure, manual & scheduled feeding, auth isolation, and analytics', async () => {
    const env = getEmulatorEnv();
    const firebase = getEmulatorFirebase();
    const clock = new FakeClock('2026-12-03T07:00:00.000Z');

    const admin = await createEmulatorUserAndToken({
      uid: 'e2e-admin-1',
      email: 'e2e-admin@example.com',
    });
    const outsider = await createEmulatorUserAndToken({
      uid: 'e2e-outsider-1',
      email: 'e2e-outsider@example.com',
    });

    await firebase.db.ref('tank_members/tank-01/e2e-admin-1').set({ role: 'admin' });
    await firebase.db.ref('tank_members/tank-02/e2e-outsider-1').set({ role: 'admin' });
    await firebase.db.ref('devices/dev-01').set({
      device_id: 'dev-01',
      tank_id: 'tank-01',
      token_hash: sha256Hex('e2e-dev-01-secret'),
      revoked: false,
    });

    const app = createApp({ env, firebase, clock });
    const server = await startTestServer(app);

    try {
      // Calibration check: valid calibration + invalid calibration
      const calBad = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/calibrations`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${admin.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          calibration_id: 'cal-bad',
          device_id: 'dev-01',
          standard_ph: 7.0,
          measured_ph: 7.25,
        }),
      });
      expect(calBad.status).toBe(201);

      // Workflow A: Valid telemetry -> RTDB -> latest -> readings
      const t1 = await fetch(`${server.baseUrl}/api/v1/devices/dev-01/readings`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer e2e-dev-01-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          schema_version: 1,
          message_id: 'wf-a-1',
          device_id: 'dev-01',
          tank_id: 'tank-01',
          uptime_ms: 1000,
          measured_at: clock.nowIso(),
          temperature: { value: 26.2, unit: 'degC', status: 'ok', error_code: null },
          ph: { value: 7.1, unit: 'pH', status: 'ok', error_code: null, calibration_id: 'cal-bad' },
        }),
      });
      expect(t1.status).toBe(201);

      const latestA = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/latest`, {
        headers: { Authorization: `Bearer ${admin.idToken}` },
      });
      expect(latestA.status).toBe(200);
      const latestAJson = (await latestA.json()) as {
        device_online: boolean;
        temperature: { value: number; is_stale: boolean };
      };
      expect(latestAJson.device_online).toBe(true);
      expect(latestAJson.temperature.value).toBe(26.2);
      expect(latestAJson.temperature.is_stale).toBe(false);

      // Workflow B: Partial sensor failure (valid temp, error pH)
      clock.advanceBy(15_000);
      const t2 = await fetch(`${server.baseUrl}/api/v1/devices/dev-01/readings`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer e2e-dev-01-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          schema_version: 1,
          message_id: 'wf-b-1',
          device_id: 'dev-01',
          tank_id: 'tank-01',
          uptime_ms: 16000,
          measured_at: clock.nowIso(),
          temperature: { value: 26.4, unit: 'degC', status: 'ok', error_code: null },
          ph: { value: null, unit: 'pH', status: 'error', error_code: 'READ_TIMEOUT' },
        }),
      });
      expect(t2.status).toBe(201);

      const latestB = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/latest`, {
        headers: { Authorization: `Bearer ${admin.idToken}` },
      });
      const latestBJson = (await latestB.json()) as {
        temperature: { value: number };
        ph: { value: number | null; status: string; error_code: string | null };
      };
      expect(latestBJson.temperature.value).toBe(26.4);
      expect(latestBJson.ph.value).toBeNull();
      expect(latestBJson.ph.status).toBe('error');
      expect(latestBJson.ph.error_code).toBe('READ_TIMEOUT');

      // Workflow C: Manual feeding lifecycle
      const feedCreate = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/feed-commands`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${admin.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ idempotency_key: 'wf-c-key', source: 'manual' }),
      });
      expect(feedCreate.status).toBe(202);
      const { command_id: cmdId } = (await feedCreate.json()) as { command_id: string };

      const poll = await fetch(`${server.baseUrl}/api/v1/devices/dev-01/feed-commands/pending`, {
        headers: { Authorization: 'Bearer e2e-dev-01-secret' },
      });
      const pollJson = (await poll.json()) as { items: Array<{ command_id: string }> };
      expect(pollJson.items.map((i) => i.command_id)).toContain(cmdId);

      const evAccept = await fetch(
        `${server.baseUrl}/api/v1/devices/dev-01/feed-commands/${cmdId}/events`,
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer e2e-dev-01-secret',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            event_id: 'ev-1',
            status: 'accepted',
            reason: null,
            reported_at: clock.nowIso(),
            uptime_ms: 17000,
          }),
        },
      );
      expect(evAccept.status).toBe(201);

      const evDone = await fetch(
        `${server.baseUrl}/api/v1/devices/dev-01/feed-commands/${cmdId}/events`,
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer e2e-dev-01-secret',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            event_id: 'ev-2',
            status: 'completed',
            reason: null,
            reported_at: clock.nowIso(),
            uptime_ms: 19000,
          }),
        },
      );
      expect(evDone.status).toBe(201);

      const cmdStatus = await fetch(
        `${server.baseUrl}/api/v1/tanks/tank-01/feed-commands/${cmdId}`,
        { headers: { Authorization: `Bearer ${admin.idToken}` } },
      );
      expect(((await cmdStatus.json()) as { status: string }).status).toBe('completed');

      // Workflow F: Cross-tank authorization isolation
      const crossFeed = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/feed-commands`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${outsider.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ idempotency_key: 'hack-1', source: 'manual' }),
      });
      expect(crossFeed.status).toBe(403);

      // Workflow G: Analytics CSV exports (aggregates, readings, feed-events)
      const aggCsv = await fetch(
        `${server.baseUrl}/api/v1/tanks/tank-01/analytics/aggregates?format=csv`,
        { headers: { Authorization: `Bearer ${admin.idToken}` } },
      );
      expect(aggCsv.status).toBe(200);
      const aggText = await aggCsv.text();
      // Temperature avg = (26.2 + 26.4)/2 = 26.3; pH was uncalibrated + error so valid_count=0, avg/min/max empty
      expect(aggText).toContain('2026-12-03T07:00:00Z,2,0,0,26.3,26.2,26.4,0,2,0,,,');

      const feedCsv = await fetch(
        `${server.baseUrl}/api/v1/tanks/tank-01/analytics/feed-events?format=csv`,
        { headers: { Authorization: `Bearer ${admin.idToken}` } },
      );
      expect(feedCsv.status).toBe(200);
      expect(await feedCsv.text()).toContain(cmdId);

      // Workflow E: Scheduled feeding (independent of open browser)
      const schedPut = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/feeding-schedule`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${admin.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          schedule_id: 'wf-e-sched',
          enabled: true,
          timezone: 'Asia/Ho_Chi_Minh',
          days_of_week: [1, 2, 3, 4, 5, 6, 7],
          times: ['08:00', '08:00'],
        }),
      });
      expect(schedPut.status).toBe(200);

      // Advance to 08:00 Asia/Ho_Chi_Minh (01:00 UTC next day)
      clock.advanceBy(18 * 3600_000 - 15_000);
      const scheduler = new FeedingScheduler(
        new FeedingService(
          new FeedingRepository(firebase.db),
          new DeviceRepository(firebase.db),
          clock,
          true,
        ),
        createLogger('silent'),
      );
      await scheduler.tick();
      await scheduler.tick();

      const pendingAfterSched = await fetch(
        `${server.baseUrl}/api/v1/devices/dev-01/feed-commands/pending`,
        { headers: { Authorization: 'Bearer e2e-dev-01-secret' } },
      );
      const schedItems = ((await pendingAfterSched.json()) as { items: Array<{ source: string }> })
        .items;
      expect(schedItems).toHaveLength(1);
      expect(schedItems[0]?.source).toBe('schedule');
    } finally {
      await server.close();
    }
  });
});
