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

describe('Emulator — Safety-Critical Feeding Transactions & Concurrency', () => {
  beforeEach(async () => {
    await clearEmulatorData();
  });

  afterAll(async () => {
    await resetFirebaseApps();
  });

  it('handles 20 concurrent idempotent requests, conflicts, concurrent events, and scheduler concurrency on real RTDB', async () => {
    const env = getEmulatorEnv();
    const firebase = getEmulatorFirebase();
    const clock = new FakeClock('2026-12-03T07:00:00.000Z');

    const admin = await createEmulatorUserAndToken({
      uid: 'conc-admin',
      email: 'conc@example.com',
    });
    await firebase.db.ref('tank_members/tank-01/conc-admin').set({ role: 'admin' });
    await firebase.db.ref('devices/dev-01').set({
      device_id: 'dev-01',
      tank_id: 'tank-01',
      token_hash: sha256Hex('dev-01-token'),
      revoked: false,
    });

    const app = createApp({ env, firebase, clock });
    const server = await startTestServer(app);

    try {
      // 1-3. 20 concurrent requests with same idempotency_key
      const responses = await Promise.all(
        Array.from({ length: 20 }, () =>
          fetch(`${server.baseUrl}/api/v1/tanks/tank-01/feed-commands`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${admin.idToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ idempotency_key: 'burst-20', source: 'manual' }),
          }),
        ),
      );

      const bodies = await Promise.all(
        responses.map(async (r) => ({
          status: r.status,
          body: (await r.json()) as { command_id?: string; error?: { code: string } },
        })),
      );

      // Every request either created (202), matched committed (200), or saw live in-flight reservation (409 IDEMPOTENCY_IN_FLIGHT)
      for (const b of bodies) {
        expect([200, 202, 409]).toContain(b.status);
        if (b.status === 409) {
          expect(b.body.error?.code).toBe('IDEMPOTENCY_IN_FLIGHT');
        }
      }

      const createdOrMatchedIds = new Set(
        bodies.filter((b) => b.status === 200 || b.status === 202).map((b) => b.body.command_id),
      );
      expect(createdOrMatchedIds.size).toBe(1);
      const commandId = Array.from(createdOrMatchedIds)[0]!;

      // Inspect persisted RTDB state directly
      const cmdsSnap = await firebase.db.ref('tanks/tank-01/feed_commands').get();
      const cmds = cmdsSnap.val() as Record<string, { command_id: string; published?: boolean }>;
      expect(Object.keys(cmds)).toEqual([commandId]);
      expect(cmds[commandId]?.published).toBe(true);

      // Retry after burst -> 200 with same command_id
      const retryRes = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/feed-commands`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${admin.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ idempotency_key: 'burst-20', source: 'manual' }),
      });
      expect(retryRes.status).toBe(200);
      expect(((await retryRes.json()) as { command_id: string }).command_id).toBe(commandId);

      // 4-5. Conflicting payload with same idempotency_key -> 409 IDEMPOTENCY_CONFLICT
      const feedingService = new FeedingService(
        new FeedingRepository(firebase.db),
        new DeviceRepository(firebase.db),
        clock,
        true,
      );
      await expect(
        feedingService.createCommand('tank-01', {
          idempotency_key: 'burst-20',
          source: 'schedule',
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_CONFLICT' });

      // 9-12. Concurrent duplicate device events & out-of-order terminal protection
      const eventResults = await Promise.all(
        Array.from({ length: 5 }, () =>
          fetch(`${server.baseUrl}/api/v1/devices/dev-01/feed-commands/${commandId}/events`, {
            method: 'POST',
            headers: {
              Authorization: 'Bearer dev-01-token',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              event_id: 'ev-complete-1',
              status: 'completed',
              reason: null,
              reported_at: clock.nowIso(),
              uptime_ms: 3000,
            }),
          }),
        ),
      );
      expect(eventResults.filter((r) => r.status === 201)).toHaveLength(1);
      expect(eventResults.filter((r) => r.status === 200 || r.status === 201)).toHaveLength(5);

      const eventsSnap = await firebase.db.ref(`feed_events/tank-01/${commandId}`).get();
      expect(Object.keys(eventsSnap.val() as Record<string, unknown>)).toEqual(['ev-complete-1']);

      // Delayed non-terminal event must NOT regress terminal 'completed' status
      const delayedAccepted = await fetch(
        `${server.baseUrl}/api/v1/devices/dev-01/feed-commands/${commandId}/events`,
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer dev-01-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            event_id: 'ev-late-accept',
            status: 'accepted',
            reason: null,
            reported_at: clock.nowIso(),
            uptime_ms: 2500,
          }),
        },
      );
      expect(delayedAccepted.status).toBe(201);
      const cmdAfterLate = await firebase.db
        .ref(`tanks/tank-01/feed_commands/${commandId}/status`)
        .get();
      expect(cmdAfterLate.val()).toBe('completed');

      // 13-15. Concurrent scheduler workers & expired commands
      clock.advanceBy(18 * 3600_000); // 2026-12-04T01:00:00Z = 08:00 Asia/Ho_Chi_Minh
      await firebase.db.ref('tanks/tank-01/feeding_schedule').set({
        schedule_id: 'sched-conc',
        enabled: true,
        timezone: 'Asia/Ho_Chi_Minh',
        days_of_week: [1, 2, 3, 4, 5, 6, 7],
        times: ['08:00'],
      });

      const workers = Array.from({ length: 5 }, () => {
        const svc = new FeedingService(
          new FeedingRepository(firebase.db),
          new DeviceRepository(firebase.db),
          clock,
          true,
        );
        return new FeedingScheduler(svc, createLogger('silent')).tick();
      });
      await Promise.all(workers);

      const pendingRes = await fetch(
        `${server.baseUrl}/api/v1/devices/dev-01/feed-commands/pending`,
        { headers: { Authorization: 'Bearer dev-01-token' } },
      );
      const pendingBody = (await pendingRes.json()) as {
        items: Array<{ command_id: string; source: string }>;
      };
      expect(pendingBody.items).toHaveLength(1);
      expect(pendingBody.items[0]?.source).toBe('schedule');

      // Advance past 10s TTL -> expired command never returned
      clock.advanceBy(11_000);
      const afterExpiry = await fetch(
        `${server.baseUrl}/api/v1/devices/dev-01/feed-commands/pending`,
        { headers: { Authorization: 'Bearer dev-01-token' } },
      );
      const afterExpiryBody = (await afterExpiry.json()) as { items: unknown[] };
      expect(afterExpiryBody.items).toHaveLength(0);
    } finally {
      await server.close();
    }
  });
});
