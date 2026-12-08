import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { get, ref, remove, set, update } from 'firebase/database';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { DEFAULT_RTDB_EMULATOR_HOST, DEMO_PROJECT_ID } from './setup';

describe('Emulator — Firebase RTDB Security Rules (firebase.rules.json)', () => {
  let testEnv: RulesTestEnvironment;

  beforeAll(async () => {
    const dbHost = process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? DEFAULT_RTDB_EMULATOR_HOST;
    const [host, portStr] = dbHost.split(':');
    const rulesPath = path.resolve(__dirname, '../../../firebase.rules.json');
    const rules = fs.readFileSync(rulesPath, 'utf8');

    testEnv = await initializeTestEnvironment({
      projectId: DEMO_PROJECT_ID,
      database: {
        host: host!,
        port: Number(portStr),
        rules,
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearDatabase();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.database();
      await set(ref(db, 'tank_members/tank-01/member-admin'), { role: 'admin' });
      await set(ref(db, 'tank_members/tank-01/member-viewer'), { role: 'viewer' });
      await set(ref(db, 'tank_members/tank-02/other-user'), true);
      await set(ref(db, 'devices/dev-01'), {
        device_id: 'dev-01',
        tank_id: 'tank-01',
        token_hash: 'secret-hash-must-not-leak',
      });
      await set(ref(db, 'tanks/tank-01/latest'), {
        tank_id: 'tank-01',
        temperature: { value: 26.2, unit: 'degC', status: 'ok' },
      });
      await set(ref(db, 'tanks/tank-01/readings/r1'), { message_id: 'r1' });
      await set(ref(db, 'tanks/tank-01/feed_commands/c1'), {
        command_id: 'c1',
        status: 'pending',
      });
      await set(ref(db, 'tanks/tank-01/feeding_schedule'), {
        schedule_id: 'sched-01',
        enabled: true,
      });
      await set(ref(db, 'tanks/tank-02/latest'), { tank_id: 'tank-02' });
    });
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it('denies all unauthenticated reads and writes', async () => {
    const unauthDb = testEnv.unauthenticatedContext().database();

    await assertFails(get(ref(unauthDb, '/')));
    await assertFails(get(ref(unauthDb, 'tanks/tank-01/latest')));
    await assertFails(get(ref(unauthDb, 'tanks/tank-01/readings')));
    await assertFails(get(ref(unauthDb, 'devices/dev-01')));
    await assertFails(set(ref(unauthDb, 'tanks/tank-01/latest'), { hacked: true }));
    await assertFails(set(ref(unauthDb, 'tank_members/tank-01/anon'), { role: 'admin' }));
  });

  it('denies cross-tank reads, broad parent-path queries, and device credential reads', async () => {
    const memberDb = testEnv.authenticatedContext('member-viewer').database();
    const outsiderDb = testEnv.authenticatedContext('outsider').database();

    // Parent-path broad reads must fail
    await assertFails(get(ref(memberDb, '/')));
    await assertFails(get(ref(memberDb, 'tanks')));
    await assertFails(get(ref(memberDb, 'tanks/tank-01')));
    await assertFails(get(ref(memberDb, 'tank_members/tank-01')));

    // Device credentials & mappings must never be readable by clients
    await assertFails(get(ref(memberDb, 'devices')));
    await assertFails(get(ref(memberDb, 'devices/dev-01')));
    await assertFails(get(ref(memberDb, 'devices/dev-01/token_hash')));

    // Cross-tank reads must fail
    await assertFails(get(ref(memberDb, 'tanks/tank-02/latest')));
    await assertFails(get(ref(memberDb, 'tanks/tank-02/readings')));
    await assertFails(get(ref(outsiderDb, 'tanks/tank-01/latest')));

    // Member can read own membership and authorized tank nodes
    await assertSucceeds(get(ref(memberDb, 'tank_members/tank-01/member-viewer')));
    await assertFails(get(ref(memberDb, 'tank_members/tank-01/member-admin')));
    await assertSucceeds(get(ref(memberDb, 'tanks/tank-01/latest')));
    await assertSucceeds(get(ref(memberDb, 'tanks/tank-01/readings')));
    await assertSucceeds(get(ref(memberDb, 'tanks/tank-01/feed_commands')));
    await assertSucceeds(get(ref(memberDb, 'tanks/tank-01/feeding_schedule')));
  });

  it('denies all direct client writes, role escalation, command manipulation, and deletions', async () => {
    const adminDb = testEnv.authenticatedContext('member-admin').database();
    const outsiderDb = testEnv.authenticatedContext('outsider').database();

    // Direct telemetry mutation
    await assertFails(set(ref(adminDb, 'tanks/tank-01/readings/r2'), { message_id: 'r2' }));
    // Direct feed command creation & status manipulation
    await assertFails(set(ref(adminDb, 'tanks/tank-01/feed_commands/c2'), { status: 'pending' }));
    await assertFails(update(ref(adminDb, 'tanks/tank-01/feed_commands/c1'), { status: 'completed' }));
    // Direct schedule mutation
    await assertFails(set(ref(adminDb, 'tanks/tank-01/feeding_schedule/enabled'), false));
    // Role escalation
    await assertFails(set(ref(outsiderDb, 'tank_members/tank-01/outsider'), { role: 'admin' }));
    await assertFails(set(ref(adminDb, 'tank_members/tank-02/member-admin'), { role: 'admin' }));
    // Device-to-tank mapping mutation
    await assertFails(update(ref(adminDb, 'devices/dev-01'), { tank_id: 'tank-02' }));
    // Deletion/replacement of protected data
    await assertFails(remove(ref(adminDb, 'tanks/tank-01/readings/r1')));
    await assertFails(set(ref(adminDb, 'tanks/tank-01/latest'), null));
  });
});
