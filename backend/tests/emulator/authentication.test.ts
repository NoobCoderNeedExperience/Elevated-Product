import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { sha256Hex } from '../../src/utils/rtdb';
import {
  clearEmulatorData,
  createEmulatorUserAndToken,
  getEmulatorEnv,
  getEmulatorFirebase,
  resetFirebaseApps,
  startTestServer,
} from './setup';

describe('Emulator — Real Firebase Authentication & Authorization', () => {
  beforeEach(async () => {
    await clearEmulatorData();
  });

  afterAll(async () => {
    await resetFirebaseApps();
  });

  it('verifies real Auth Emulator ID tokens, enforces tank_members roles, and isolates devices', async () => {
    const env = getEmulatorEnv();
    const firebase = getEmulatorFirebase();
    const app = createApp({ env, firebase });
    const server = await startTestServer(app);

    try {
      const adminUser = await createEmulatorUserAndToken({
        uid: 'emu-admin-1',
        email: 'admin1@example.com',
      });
      const viewerUser = await createEmulatorUserAndToken({
        uid: 'emu-viewer-1',
        email: 'viewer1@example.com',
      });
      const outsiderUser = await createEmulatorUserAndToken({
        uid: 'emu-outsider-1',
        email: 'outsider1@example.com',
      });
      const tank2Admin = await createEmulatorUserAndToken({
        uid: 'emu-admin-2',
        email: 'admin2@example.com',
      });

      await firebase.db.ref('tank_members/tank-01/emu-admin-1').set({ role: 'admin' });
      await firebase.db.ref('tank_members/tank-01/emu-viewer-1').set({ role: 'viewer' });
      await firebase.db.ref('tank_members/tank-02/emu-admin-2').set({ role: 'admin' });

      await firebase.db.ref('devices/dev-01').set({
        device_id: 'dev-01',
        tank_id: 'tank-01',
        token_hash: sha256Hex('emu-dev-01-secret'),
        revoked: false,
      });
      await firebase.db.ref('devices/dev-02').set({
        device_id: 'dev-02',
        tank_id: 'tank-02',
        token_hash: sha256Hex('emu-dev-02-secret'),
        revoked: false,
      });

      // 1. Missing and invalid user tokens -> 401
      const noToken = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/latest`);
      expect(noToken.status).toBe(401);

      const badToken = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/latest`, {
        headers: { Authorization: 'Bearer not-a-valid-firebase-jwt' },
      });
      expect(badToken.status).toBe(401);

      // 2. Outsider and tank-02 admin cannot read or mutate tank-01 -> 403
      const outsiderRead = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/latest`, {
        headers: { Authorization: `Bearer ${outsiderUser.idToken}` },
      });
      expect(outsiderRead.status).toBe(403);

      const crossTankRead = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/latest`, {
        headers: { Authorization: `Bearer ${tank2Admin.idToken}` },
      });
      expect(crossTankRead.status).toBe(403);

      // 3. Viewer can read tank-01 latest/readings/schedule, but cannot mutate -> 403
      const viewerRead = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/latest`, {
        headers: { Authorization: `Bearer ${viewerUser.idToken}` },
      });
      expect(viewerRead.status).toBe(200);

      const viewerFeed = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/feed-commands`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${viewerUser.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ idempotency_key: 'viewer-try', source: 'manual' }),
      });
      expect(viewerFeed.status).toBe(403);

      const viewerSchedule = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/feeding-schedule`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${viewerUser.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          schedule_id: 's1',
          enabled: true,
          timezone: 'Asia/Ho_Chi_Minh',
          days_of_week: [1],
          times: ['08:00'],
        }),
      });
      expect(viewerSchedule.status).toBe(403);

      // 4. Admin can mutate tank-01 -> 202
      const adminFeed = await fetch(`${server.baseUrl}/api/v1/tanks/tank-01/feed-commands`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminUser.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ idempotency_key: 'admin-ok-1', source: 'manual' }),
      });
      expect(adminFeed.status).toBe(202);

      // 5. Device credential checks: valid, wrong token (401), impersonating dev-02 (401), revoked (403)
      const devBad = await fetch(`${server.baseUrl}/api/v1/devices/dev-01/feed-commands/pending`, {
        headers: { Authorization: 'Bearer wrong-secret' },
      });
      expect(devBad.status).toBe(401);

      const devCross = await fetch(`${server.baseUrl}/api/v1/devices/dev-02/feed-commands/pending`, {
        headers: { Authorization: 'Bearer emu-dev-01-secret' },
      });
      expect(devCross.status).toBe(401);

      const devOk = await fetch(`${server.baseUrl}/api/v1/devices/dev-01/feed-commands/pending`, {
        headers: { Authorization: 'Bearer emu-dev-01-secret' },
      });
      expect(devOk.status).toBe(200);
      const devOkBody = (await devOk.json()) as { items: Array<{ command_id: string }> };
      expect(devOkBody.items).toHaveLength(1);

      await firebase.db.ref('devices/dev-01/revoked').set(true);
      const devRevoked = await fetch(
        `${server.baseUrl}/api/v1/devices/dev-01/feed-commands/pending`,
        {
          headers: { Authorization: 'Bearer emu-dev-01-secret' },
        },
      );
      expect(devRevoked.status).toBe(403);
    } finally {
      await server.close();
    }
  });
});
