import { describe, expect, it } from 'vitest';
import { runRetentionCleanup } from '../../src/services/retention.service';
import { createTestContext } from '../helpers/in-memory-firebase';

describe('12-month retention cleanup', () => {
  it('reports expired readings, commands, events, and metadata in dry-run without deleting and deletes only expired records on execute', async () => {
    const ctx = createTestContext();
    ctx.clock.setIso('2026-12-03T07:00:00.000Z');

    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    // Expired (> 12 months: 2025-11-01)
    await ctx.db.ref('tanks/tank-01/readings/old-r1').set({
      message_id: 'old-r1',
      received_at: '2025-11-01T00:00:00.000Z',
    });
    await ctx.db.ref('tanks/tank-01/feed_commands/old-cmd1').set({
      command_id: 'old-cmd1',
      created_at: '2025-11-01T00:00:00.000Z',
    });
    await ctx.db.ref('feed_events/tank-01/old-cmd1/ev1').set({
      event_id: 'ev1',
      received_at: '2025-11-01T00:00:02.000Z',
    });
    await ctx.db.ref('feed_idempotency/tank-01/old-idem').set({
      command_id: 'old-cmd1',
      created_at: '2025-11-01T00:00:00.000Z',
    });
    await ctx.db.ref('feeding_occurrences/tank-01/old-occ').set({
      command_id: 'old-cmd1',
      claimed_at: '2025-11-01T00:00:00.000Z',
    });

    // Recent (< 12 months: 2026-10-01)
    await ctx.db.ref('tanks/tank-01/readings/new-r1').set({
      message_id: 'new-r1',
      received_at: '2026-10-01T00:00:00.000Z',
    });
    await ctx.db.ref('aggregates/tank-01/2025-11-01T00-00-00Z').set({
      bucket_start: '2025-11-01T00:00:00Z',
    });

    const dryReport = await runRetentionCleanup(ctx.db, ctx.clock, { dryRun: true });
    expect(dryReport.dry_run).toBe(true);
    expect(dryReport.totals).toEqual({
      readings_expired: 1,
      feed_commands_expired: 1,
      feed_events_expired: 1,
      idempotency_expired: 1,
      occurrences_expired: 1,
    });
    expect((await ctx.db.ref('tanks/tank-01/readings/old-r1').get()).exists()).toBe(true);

    const execReport = await runRetentionCleanup(ctx.db, ctx.clock, { dryRun: false });
    expect(execReport.dry_run).toBe(false);
    expect(execReport.totals).toEqual({
      readings_expired: 1,
      feed_commands_expired: 1,
      feed_events_expired: 1,
      idempotency_expired: 1,
      occurrences_expired: 1,
    });

    expect((await ctx.db.ref('tanks/tank-01/readings/old-r1').get()).exists()).toBe(false);
    expect((await ctx.db.ref('tanks/tank-01/feed_commands/old-cmd1').get()).exists()).toBe(false);
    expect((await ctx.db.ref('feed_events/tank-01/old-cmd1/ev1').get()).exists()).toBe(false);
    expect((await ctx.db.ref('feed_idempotency/tank-01/old-idem').get()).exists()).toBe(false);
    expect((await ctx.db.ref('feeding_occurrences/tank-01/old-occ').get()).exists()).toBe(false);
    expect((await ctx.db.ref('tanks/tank-01/readings/new-r1').get()).exists()).toBe(true);
    expect((await ctx.db.ref('aggregates/tank-01/2025-11-01T00-00-00Z').get()).exists()).toBe(true);
  });

  it('discovers orphaned tanks, processes multiple bounded batches, and skips records missing timestamps without looping', async () => {
    const ctx = createTestContext();
    ctx.clock.setIso('2026-12-03T07:00:00.000Z');

    // Orphaned tank (not in devices or tank_members) with 5 expired readings + 1 missing timestamp
    for (let i = 1; i <= 5; i++) {
      await ctx.db.ref(`tanks/orphan-tank/readings/r-${i}`).set({
        message_id: `r-${i}`,
        received_at: `2025-10-0${i}T00:00:00.000Z`,
      });
    }
    await ctx.db.ref('tanks/orphan-tank/readings/no-ts').set({
      message_id: 'no-ts',
    });
    // Orphaned feed event without matching feed_command
    await ctx.db.ref('feed_events/orphan-tank/cmd-gone/ev-1').set({
      event_id: 'ev-1',
      received_at: '2025-10-01T00:00:00.000Z',
    });

    const dryReport = await runRetentionCleanup(ctx.db, ctx.clock, {
      dryRun: true,
      batchSize: 2,
    });
    expect(dryReport.tanks.map((t) => t.tank_id)).toContain('orphan-tank');
    expect(dryReport.totals.readings_expired).toBe(5);
    expect(dryReport.totals.feed_events_expired).toBe(1);

    const execReport = await runRetentionCleanup(ctx.db, ctx.clock, {
      dryRun: false,
      batchSize: 2,
    });
    expect(execReport.totals.readings_expired).toBe(5);
    expect(execReport.totals.feed_events_expired).toBe(1);
    expect((await ctx.db.ref('tanks/orphan-tank/readings/no-ts').get()).exists()).toBe(true);
  });

  it('paginates deterministically when more than 2 * batchSize + 1 expired records share the exact same timestamp', async () => {
    const ctx = createTestContext();
    ctx.clock.setIso('2026-12-03T07:00:00.000Z');

    const batchSize = 3;
    const expiredCount = 2 * batchSize + 1; // 7 records sharing one timestamp
    const sharedTs = '2025-10-01T00:00:00.000Z';

    for (let i = 1; i <= expiredCount; i++) {
      await ctx.db.ref(`tanks/tank-same-ts/readings/r-${i}`).set({
        message_id: `r-${i}`,
        received_at: sharedTs,
      });
    }
    // Missing timestamp (must be skipped without looping) and newer records (must be retained)
    await ctx.db.ref('tanks/tank-same-ts/readings/no-ts').set({
      message_id: 'no-ts',
    });
    await ctx.db.ref('tanks/tank-same-ts/readings/new-1').set({
      message_id: 'new-1',
      received_at: '2026-10-01T00:00:00.000Z',
    });

    const origRef = ctx.db.ref.bind(ctx.db);
    const observedLimits: number[] = [];
    ctx.db.ref = (path = '') => {
      const ref = origRef(path);
      if (path === 'tanks/tank-same-ts/readings') {
        const origOrderBy = ref.orderByChild.bind(ref);
        ref.orderByChild = (field: string) => {
          const q = origOrderBy(field);
          const wrapQuery = (inner: typeof q): typeof q => ({
            orderByChild: (f) => wrapQuery(inner.orderByChild(f)),
            equalTo: (v) => wrapQuery(inner.equalTo(v)),
            startAt: (v, k) => wrapQuery(inner.startAt(v, k)),
            endAt: (v, k) => wrapQuery(inner.endAt(v, k)),
            limitToFirst: (n) => {
              observedLimits.push(n);
              return wrapQuery(inner.limitToFirst(n));
            },
            limitToLast: (n) => wrapQuery(inner.limitToLast(n)),
            get: () => inner.get(),
          });
          return wrapQuery(q);
        };
      }
      return ref;
    };

    const dryReport = await runRetentionCleanup(ctx.db, ctx.clock, {
      dryRun: true,
      batchSize,
      tankIds: ['tank-same-ts'],
    });
    expect(dryReport.totals.readings_expired).toBe(expiredCount);
    expect(observedLimits.length).toBeGreaterThanOrEqual(3);
    expect(observedLimits.every((n) => n === batchSize)).toBe(true);

    // Nothing deleted in dry-run
    for (let i = 1; i <= expiredCount; i++) {
      expect((await ctx.db.ref(`tanks/tank-same-ts/readings/r-${i}`).get()).exists()).toBe(true);
    }

    const execReport = await runRetentionCleanup(ctx.db, ctx.clock, {
      dryRun: false,
      batchSize,
      tankIds: ['tank-same-ts'],
    });
    expect(execReport.totals.readings_expired).toBe(expiredCount);

    for (let i = 1; i <= expiredCount; i++) {
      expect((await ctx.db.ref(`tanks/tank-same-ts/readings/r-${i}`).get()).exists()).toBe(false);
    }
    expect((await ctx.db.ref('tanks/tank-same-ts/readings/new-1').get()).exists()).toBe(true);
    expect((await ctx.db.ref('tanks/tank-same-ts/readings/no-ts').get()).exists()).toBe(true);
  });
});
