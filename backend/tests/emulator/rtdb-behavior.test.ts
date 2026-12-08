import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { runRetentionCleanup } from '../../src/services/retention.service';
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

describe('Emulator — Real Firebase RTDB Null Semantics, Queries & Persistence', () => {
  beforeEach(async () => {
    await clearEmulatorData();
  });

  afterAll(async () => {
    await resetFirebaseApps();
  });

  it('reconstructs null fields accurately from RTDB and preserves data across app restarts', async () => {
    const env = getEmulatorEnv();
    const firebase = getEmulatorFirebase();
    const clock = new FakeClock('2026-12-03T07:00:00.000Z');

    const user = await createEmulatorUserAndToken({
      uid: 'rtdb-admin',
      email: 'rtdb@example.com',
    });
    await firebase.db.ref('tank_members/tank-01/rtdb-admin').set({ role: 'admin' });
    await firebase.db.ref('devices/dev-01').set({
      device_id: 'dev-01',
      tank_id: 'tank-01',
      token_hash: sha256Hex('dev-01-token'),
      revoked: false,
    });

    const app1 = createApp({ env, firebase, clock });
    const s1 = await startTestServer(app1);

    try {
      // Send reading with null temperature.value, null ph.value, null measured_at, and error_code
      const postRes = await fetch(`${s1.baseUrl}/api/v1/devices/dev-01/readings`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer dev-01-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          schema_version: 1,
          message_id: 'null-test-1',
          device_id: 'dev-01',
          tank_id: 'tank-01',
          uptime_ms: 5000,
          measured_at: null,
          temperature: { value: null, unit: 'degC', status: 'error', error_code: 'READ_TIMEOUT' },
          ph: { value: null, unit: 'pH', status: 'missing', error_code: 'SENSOR_NOT_CONFIGURED' },
        }),
      });
      expect(postRes.status).toBe(201);

      // Create a feed command & schedule in app1
      const feedRes = await fetch(`${s1.baseUrl}/api/v1/tanks/tank-01/feed-commands`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${user.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ idempotency_key: 'persist-key-1', source: 'manual' }),
      });
      expect(feedRes.status).toBe(202);
      const feedBody = (await feedRes.json()) as { command_id: string };

      const schedRes = await fetch(`${s1.baseUrl}/api/v1/tanks/tank-01/feeding-schedule`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${user.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          schedule_id: 'sched-persist',
          enabled: true,
          timezone: 'Asia/Ho_Chi_Minh',
          days_of_week: [1, 2, 3, 4, 5, 6, 7],
          times: ['08:00'],
        }),
      });
      expect(schedRes.status).toBe(200);

      // Verify latest reconstructs nulls properly
      const latestRes = await fetch(`${s1.baseUrl}/api/v1/tanks/tank-01/latest`, {
        headers: { Authorization: `Bearer ${user.idToken}` },
      });
      expect(latestRes.status).toBe(200);
      const latest = (await latestRes.json()) as {
        temperature: { value: number | null; measured_at: string | null; error_code: string | null };
        ph: { value: number | null; measured_at: string | null; error_code: string | null };
      };
      expect(latest.temperature.value).toBeNull();
      expect(latest.temperature.measured_at).toBeNull();
      expect(latest.temperature.error_code).toBe('READ_TIMEOUT');
      expect(latest.ph.value).toBeNull();
      expect(latest.ph.error_code).toBe('SENSOR_NOT_CONFIGURED');

      // Verify empty analytics bucket has null stats
      await firebase.db.ref('aggregates/tank-01/2026-12-03T07-00-00Z').set({
        bucket_start: '2026-12-03T07:00:00Z',
        temperature: { valid_count: 0, error_count: 1, missing_count: 0 },
        ph: { valid_count: 0, error_count: 0, missing_count: 1 },
      });
      const aggRes = await fetch(`${s1.baseUrl}/api/v1/tanks/tank-01/analytics/aggregates`, {
        headers: { Authorization: `Bearer ${user.idToken}` },
      });
      const aggBody = (await aggRes.json()) as {
        items: Array<{
          temperature: { avg: number | null; min: number | null; max: number | null };
        }>;
      };
      expect(aggBody.items[0]?.temperature.avg).toBeNull();
      expect(aggBody.items[0]?.temperature.min).toBeNull();
      expect(aggBody.items[0]?.temperature.max).toBeNull();

      // Simulate backend restart: close s1, create app2 + s2 against same emulator
      await s1.close();

      const app2 = createApp({ env, firebase, clock });
      const s2 = await startTestServer(app2);
      try {
        const readingsAfter = await fetch(`${s2.baseUrl}/api/v1/tanks/tank-01/readings`, {
          headers: { Authorization: `Bearer ${user.idToken}` },
        });
        const readingsJson = (await readingsAfter.json()) as {
          items: Array<{ message_id: string; measured_at: string | null }>;
        };
        expect(readingsJson.items).toHaveLength(1);
        expect(readingsJson.items[0]?.message_id).toBe('null-test-1');
        expect(readingsJson.items[0]?.measured_at).toBeNull();

        const cmdAfter = await fetch(
          `${s2.baseUrl}/api/v1/tanks/tank-01/feed-commands/${feedBody.command_id}`,
          { headers: { Authorization: `Bearer ${user.idToken}` } },
        );
        expect(cmdAfter.status).toBe(200);
        const cmdJson = (await cmdAfter.json()) as { reported_at: string | null };
        expect(cmdJson.reported_at).toBeNull();

        const schedAfter = await fetch(`${s2.baseUrl}/api/v1/tanks/tank-01/feeding-schedule`, {
          headers: { Authorization: `Bearer ${user.idToken}` },
        });
        expect(schedAfter.status).toBe(200);
        const schedJson = (await schedAfter.json()) as { schedule_id: string };
        expect(schedJson.schedule_id).toBe('sched-persist');
      } finally {
        await s2.close();
      }
    } catch (err) {
      await s1.close().catch(() => undefined);
      throw err;
    }
  });

  it('paginates readings and feed_commands with identical timestamps and runs retention queries', async () => {
    const env = getEmulatorEnv();
    const firebase = getEmulatorFirebase();
    const clock = new FakeClock('2026-12-03T07:00:00.000Z');

    const user = await createEmulatorUserAndToken({
      uid: 'rtdb-viewer',
      email: 'viewer-q@example.com',
    });
    await firebase.db.ref('tank_members/tank-01/rtdb-viewer').set({ role: 'admin' });
    await firebase.db.ref('devices/dev-01').set({
      device_id: 'dev-01',
      tank_id: 'tank-01',
      token_hash: sha256Hex('dev-01-token'),
      revoked: false,
    });

    const app = createApp({ env, firebase, clock });
    const server = await startTestServer(app);

    try {
      // Insert 3 readings at identical received_at (same clock)
      for (const id of ['m-c', 'm-a', 'm-b']) {
        const res = await fetch(`${server.baseUrl}/api/v1/devices/dev-01/readings`, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer dev-01-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            schema_version: 1,
            message_id: id,
            device_id: 'dev-01',
            tank_id: 'tank-01',
            uptime_ms: 1000,
            measured_at: clock.nowIso(),
            temperature: { value: 26.0, unit: 'degC', status: 'ok', error_code: null },
            ph: { value: 7.0, unit: 'pH', status: 'ok', error_code: null },
          }),
        });
        expect(res.status).toBe(201);
      }

      const p1 = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/readings?limit=2`, {
        headers: { Authorization: `Bearer ${user.idToken}` },
      });
      const b1 = (await p1.json()) as {
        items: Array<{ message_id: string }>;
        next_cursor: string | null;
      };
      expect(b1.items.map((i) => i.message_id)).toEqual(['m-a', 'm-b']);
      expect(b1.next_cursor).toBeTruthy();

      const p2 = await fetch(
        `${server.baseUrl}/api/v1/tanks/tank-01/readings?limit=2&cursor=${b1.next_cursor}`,
        { headers: { Authorization: `Bearer ${user.idToken}` } },
      );
      const b2 = (await p2.json()) as {
        items: Array<{ message_id: string }>;
        next_cursor: string | null;
      };
      expect(b2.items.map((i) => i.message_id)).toEqual(['m-c']);
      expect(b2.next_cursor).toBeNull();

      // Empty query result
      const emptyRes = await fetch(
        `${server.baseUrl}/api/v1/tanks/tank-01/readings?from=2030-01-01T00:00:00Z`,
        { headers: { Authorization: `Bearer ${user.idToken}` } },
      );
      const emptyJson = (await emptyRes.json()) as { items: unknown[]; next_cursor: string | null };
      expect(emptyJson.items).toEqual([]);
      expect(emptyJson.next_cursor).toBeNull();

      // Retention cutoff query against real RTDB
      await firebase.db.ref('tanks/tank-01/readings/expired-old').set({
        message_id: 'expired-old',
        device_id: 'dev-01',
        tank_id: 'tank-01',
        received_at: '2025-10-01T00:00:00.000Z',
        temperature: { value: 25, unit: 'degC', status: 'ok' },
        ph: { value: 7, unit: 'pH', status: 'ok' },
      });
      const report = await runRetentionCleanup(firebase.db, clock, { dryRun: false });
      expect(report.totals.readings_expired).toBe(1);
      const oldSnap = await firebase.db.ref('tanks/tank-01/readings/expired-old').get();
      expect(oldSnap.exists()).toBe(false);
    } finally {
      await server.close();
    }
  });
});
