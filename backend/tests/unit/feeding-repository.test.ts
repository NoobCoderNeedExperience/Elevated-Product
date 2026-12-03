import { describe, expect, it } from 'vitest';
import { DeviceRepository } from '../../src/repositories/device.repository';
import { FeedingRepository } from '../../src/repositories/feeding.repository';
import { FeedingService } from '../../src/services/feeding.service';
import { ApiError } from '../../src/utils/errors';
import { createTestContext } from '../helpers/in-memory-firebase';

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('FeedingRepository concurrency, fencing, and event recovery', () => {
  it('prevents live reservation takeover using barriers and exposes at most one pending command', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    const feedingRepo = new FeedingRepository(ctx.db);
    const service = new FeedingService(
      feedingRepo,
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );

    const reservedBarrier = createDeferred();
    const resumeWriteBarrier = createDeferred();

    const origRef = ctx.db.ref.bind(ctx.db);
    let pauseFirstWrite = true;
    ctx.db.ref = (path = '') => {
      const ref = origRef(path);
      if (path.startsWith('tanks/tank-01/feed_commands/') && pauseFirstWrite) {
        const origSet = ref.set.bind(ref);
        ref.set = async (value: unknown) => {
          if (pauseFirstWrite) {
            pauseFirstWrite = false;
            reservedBarrier.resolve();
            await resumeWriteBarrier.promise;
          }
          return origSet(value);
        };
      }
      return ref;
    };

    // A reserves the key and pauses right before writing feed_commands
    const reqA = service.createCommand('tank-01', {
      idempotency_key: 'barrier-key',
      source: 'manual',
    });
    await reservedBarrier.promise;

    // While A is paused, GET /pending must not expose anything
    const pendingWhilePaused = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pendingWhilePaused).toHaveLength(0);

    // B retries the same key while A's reservation is still live -> must NOT take over
    await expect(
      service.createCommand('tank-01', {
        idempotency_key: 'barrier-key',
        source: 'manual',
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'IDEMPOTENCY_IN_FLIGHT',
    });

    // Resume A and let it finish writing & committing
    resumeWriteBarrier.resolve();
    const resA = await reqA;
    expect(resA.created).toBe(true);

    // Poll GET /pending -> exactly one command returned
    const pendingAfterA = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pendingAfterA).toHaveLength(1);
    expect(pendingAfterA[0]?.command_id).toBe(resA.command.command_id);

    // Safe idempotent retry returns the original command
    const retryAfterCommit = await service.createCommand('tank-01', {
      idempotency_key: 'barrier-key',
      source: 'manual',
    });
    expect(retryAfterCommit.created).toBe(false);
    expect(retryAfterCommit.command.command_id).toBe(resA.command.command_id);
  });

  it('fences out a stale claimant after lease expiry and recovers interrupted reservations', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    const feedingRepo = new FeedingRepository(ctx.db);
    const service = new FeedingService(
      feedingRepo,
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );

    const reservedBarrier = createDeferred();
    const resumeStaleA = createDeferred();

    const origRef = ctx.db.ref.bind(ctx.db);
    let pauseFirstWrite = true;
    ctx.db.ref = (path = '') => {
      const ref = origRef(path);
      if (path.startsWith('tanks/tank-01/feed_commands/') && pauseFirstWrite) {
        const origSet = ref.set.bind(ref);
        ref.set = async (value: unknown) => {
          if (pauseFirstWrite) {
            pauseFirstWrite = false;
            reservedBarrier.resolve();
            await resumeStaleA.promise;
          }
          return origSet(value);
        };
      }
      return ref;
    };

    // A reserves the key and stalls past RESERVATION_STALE_MS (5s)
    const reqA = service
      .createCommand('tank-01', {
        idempotency_key: 'stale-key',
        source: 'manual',
      })
      .catch((err: unknown) => err);
    await reservedBarrier.promise;

    ctx.clock.advanceBy(5_000);

    // B recovers the stale reservation and publishes its command
    const resB = await service.createCommand('tank-01', {
      idempotency_key: 'stale-key',
      source: 'manual',
    });
    expect(resB.created).toBe(true);

    // Resume stale A: A must be fenced out and must not publish a second pending command
    resumeStaleA.resolve();
    await reqA;

    const pending = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pending).toHaveLength(1);
    expect(pending[0]?.command_id).toBe(resB.command.command_id);

    // Genuine interrupted reservation after command write (published: false, before commit)
    const partialCmdId = 'feed-partial-1';
    await ctx.db.ref('feed_idempotency/tank-01/partial-key').set({
      command_id: partialCmdId,
      state: 'reserved',
      claim_token: 'crashed-token',
      created_at: ctx.clock.nowIso(),
    });
    await ctx.db.ref(`tanks/tank-01/feed_commands/${partialCmdId}`).set({
      schema_version: 1,
      command_id: partialCmdId,
      device_id: 'dev-01',
      tank_id: 'tank-01',
      type: 'feed_once',
      source: 'manual',
      idempotency_key: 'partial-key',
      status: 'pending',
      published: false,
      created_at: ctx.clock.nowIso(),
      expires_at: new Date(ctx.clock.now() + 10_000).toISOString(),
    });

    // Unpublished/uncommitted command is hidden from GET /pending
    const pendingBeforeRecovery = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pendingBeforeRecovery.map((c) => c.command_id)).not.toContain(partialCmdId);

    // Retry promotes the existing command without creating a duplicate
    const recovered = await service.createCommand('tank-01', {
      idempotency_key: 'partial-key',
      source: 'manual',
    });
    expect(recovered.created).toBe(false);
    expect(recovered.command.command_id).toBe(partialCmdId);

    const pendingAfterRecovery = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pendingAfterRecovery.map((c) => c.command_id)).toContain(partialCmdId);
  });

  it('leaves event recoverable when command transaction aborts or command is missing, and handles out-of-order terminal events', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    const feedingRepo = new FeedingRepository(ctx.db);
    const service = new FeedingService(
      feedingRepo,
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );

    const { command } = await service.createCommand('tank-01', {
      idempotency_key: 'event-recovery-key',
      source: 'manual',
    });

    // Force an aborted command transaction (committed: false without throwing)
    const origRef = ctx.db.ref.bind(ctx.db);
    let abortCmdTxOnce = true;
    ctx.db.ref = (path = '') => {
      const ref = origRef(path);
      if (path === `tanks/tank-01/feed_commands/${command.command_id}` && abortCmdTxOnce) {
        const origTx = ref.transaction.bind(ref);
        ref.transaction = async (updater) => {
          if (abortCmdTxOnce) {
            abortCmdTxOnce = false;
            const snap = await ref.get();
            return { committed: false, snapshot: snap };
          }
          return origTx(updater);
        };
      }
      return ref;
    };

    const eventInput = {
      event_id: 'ev-abort-1',
      status: 'completed' as const,
      reason: null,
      reported_at: '2026-12-03T07:00:02.000Z',
      uptime_ms: 5000,
    };

    await expect(
      service.recordDeviceEvent({ deviceId: 'dev-01', tankId: 'tank-01' }, command.command_id, eventInput),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'COMMAND_UPDATE_ABORTED',
    });

    // Event must NOT be marked applied_to_command: true
    const storedAfterAbort = (
      await ctx.db.ref(`feed_events/tank-01/${command.command_id}/ev-abort-1`).get()
    ).val() as { applied_to_command?: boolean };
    expect(storedAfterAbort.applied_to_command).toBe(false);

    // Retry same event_id reconciles and applies the transition
    const retried = await service.recordDeviceEvent(
      { deviceId: 'dev-01', tankId: 'tank-01' },
      command.command_id,
      eventInput,
    );
    expect(retried.duplicate).toBe(true);
    expect(retried.command.status).toBe('completed');

    const storedAfterRetry = (
      await ctx.db.ref(`feed_events/tank-01/${command.command_id}/ev-abort-1`).get()
    ).val() as { applied_to_command?: boolean };
    expect(storedAfterRetry.applied_to_command).toBe(true);

    // Out-of-order event against existing terminal command: marked processed without changing terminal state
    const outOfOrder = await service.recordDeviceEvent(
      { deviceId: 'dev-01', tankId: 'tank-01' },
      command.command_id,
      {
        event_id: 'ev-ooo-1',
        status: 'accepted',
        reason: null,
        reported_at: '2026-12-03T07:00:01.000Z',
        uptime_ms: 3000,
      },
    );
    expect(outOfOrder.ignoredOutOfOrder).toBe(true);
    expect(outOfOrder.command.status).toBe('completed');

    const storedOoo = (
      await ctx.db.ref(`feed_events/tank-01/${command.command_id}/ev-ooo-1`).get()
    ).val() as { applied_to_command?: boolean };
    expect(storedOoo.applied_to_command).toBe(true);

    // Reused event_id with different payload still returns 409 EVENT_ID_CONFLICT
    await expect(
      service.recordDeviceEvent(
        { deviceId: 'dev-01', tankId: 'tank-01' },
        command.command_id,
        {
          event_id: 'ev-abort-1',
          status: 'failed',
          reason: 'motor_jam',
          reported_at: '2026-12-03T07:00:04.000Z',
          uptime_ms: 6000,
        },
      ),
    ).rejects.toSatisfy((err: unknown) => err instanceof ApiError && err.code === 'EVENT_ID_CONFLICT');
  });

  it('preserves committed command when markCommandPublished fails after commit and repairs it on retry', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    const feedingRepo = new FeedingRepository(ctx.db);
    const service = new FeedingService(
      feedingRepo,
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );

    const origRef = ctx.db.ref.bind(ctx.db);
    let failPublishOnce = false;
    let committedOnAttempt = false;
    ctx.db.ref = (path = '') => {
      const ref = origRef(path);
      if (path === 'feed_idempotency/tank-01/post-commit-key') {
        const origTx = ref.transaction.bind(ref);
        ref.transaction = async (updater) => {
          const result = await origTx(updater);
          const val = result.snapshot.val() as { state?: string } | null;
          if (result.committed && val?.state === 'committed' && !committedOnAttempt) {
            committedOnAttempt = true;
            failPublishOnce = true;
          }
          return result;
        };
      }
      if (path.startsWith('tanks/tank-01/feed_commands/')) {
        const origTx = ref.transaction.bind(ref);
        ref.transaction = async (updater) => {
          if (failPublishOnce) {
            failPublishOnce = false;
            throw new Error('Simulated publish failure');
          }
          return origTx(updater);
        };
      }
      return ref;
    };

    await expect(
      service.createCommand('tank-01', {
        idempotency_key: 'post-commit-key',
        source: 'manual',
      }),
    ).rejects.toThrow('Simulated publish failure');

    // Committed reservation and original unpublished command must remain stored
    const idemSnap = await ctx.db.ref('feed_idempotency/tank-01/post-commit-key').get();
    const idemVal = idemSnap.val() as { state?: string; command_id?: string } | null;
    expect(idemVal?.state).toBe('committed');
    expect(idemVal?.command_id).toBeTruthy();

    const originalCommandId = idemVal!.command_id!;
    const cmdSnapBeforeRetry = await ctx.db
      .ref(`tanks/tank-01/feed_commands/${originalCommandId}`)
      .get();
    expect(cmdSnapBeforeRetry.exists()).toBe(true);
    expect((cmdSnapBeforeRetry.val() as { published?: boolean }).published).toBe(false);

    // Poll GET /pending before retry: committed reservation confirms the single command
    const pendingBeforeRetry = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pendingBeforeRetry).toHaveLength(1);
    expect(pendingBeforeRetry[0]?.command_id).toBe(originalCommandId);

    // Retry with the same idempotency key repairs publication and returns original command_id
    const retried = await service.createCommand('tank-01', {
      idempotency_key: 'post-commit-key',
      source: 'manual',
    });
    expect(retried.created).toBe(false);
    expect(retried.command.command_id).toBe(originalCommandId);

    const cmdSnapAfterRetry = await ctx.db
      .ref(`tanks/tank-01/feed_commands/${originalCommandId}`)
      .get();
    expect((cmdSnapAfterRetry.val() as { published?: boolean }).published).toBe(true);

    // Poll GET /pending after retry: still exactly one command
    const pendingAfterRetry = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pendingAfterRetry).toHaveLength(1);
    expect(pendingAfterRetry[0]?.command_id).toBe(originalCommandId);
  });

  it('repairs post-commit publish failure under concurrent retries without creating a second command', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    const feedingRepo = new FeedingRepository(ctx.db);
    const service = new FeedingService(
      feedingRepo,
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );

    const origRef = ctx.db.ref.bind(ctx.db);
    let failPublishOnce = false;
    let committedOnAttempt = false;
    ctx.db.ref = (path = '') => {
      const ref = origRef(path);
      if (path === 'feed_idempotency/tank-01/post-commit-concurrent-key') {
        const origTx = ref.transaction.bind(ref);
        ref.transaction = async (updater) => {
          const result = await origTx(updater);
          const val = result.snapshot.val() as { state?: string } | null;
          if (result.committed && val?.state === 'committed' && !committedOnAttempt) {
            committedOnAttempt = true;
            failPublishOnce = true;
          }
          return result;
        };
      }
      if (path.startsWith('tanks/tank-01/feed_commands/')) {
        const origTx = ref.transaction.bind(ref);
        ref.transaction = async (updater) => {
          if (failPublishOnce) {
            failPublishOnce = false;
            throw new Error('Simulated publish failure');
          }
          return origTx(updater);
        };
      }
      return ref;
    };

    await expect(
      service.createCommand('tank-01', {
        idempotency_key: 'post-commit-concurrent-key',
        source: 'manual',
      }),
    ).rejects.toThrow('Simulated publish failure');

    const idemVal = (
      await ctx.db.ref('feed_idempotency/tank-01/post-commit-concurrent-key').get()
    ).val() as { state?: string; command_id?: string };
    expect(idemVal.state).toBe('committed');
    const originalCommandId = idemVal.command_id!;

    const pendingBefore = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pendingBefore).toHaveLength(1);
    expect(pendingBefore[0]?.command_id).toBe(originalCommandId);

    const [retryA, retryB] = await Promise.all([
      service.createCommand('tank-01', {
        idempotency_key: 'post-commit-concurrent-key',
        source: 'manual',
      }),
      service.createCommand('tank-01', {
        idempotency_key: 'post-commit-concurrent-key',
        source: 'manual',
      }),
    ]);

    expect(retryA.created).toBe(false);
    expect(retryB.created).toBe(false);
    expect(retryA.command.command_id).toBe(originalCommandId);
    expect(retryB.command.command_id).toBe(originalCommandId);

    const allCommands = (await ctx.db.ref('tanks/tank-01/feed_commands').get()).val() as Record<
      string,
      { published?: boolean }
    >;
    expect(Object.keys(allCommands)).toEqual([originalCommandId]);
    expect(allCommands[originalCommandId]?.published).toBe(true);

    const pendingAfter = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pendingAfter).toHaveLength(1);
    expect(pendingAfter[0]?.command_id).toBe(originalCommandId);
  });

  it('throws COMMAND_NOT_FOUND when a committed reservation points to a missing command', async () => {
    const ctx = createTestContext({ feedingEnabled: true });
    await ctx.db.ref('devices/dev-01').set({ device_id: 'dev-01', tank_id: 'tank-01' });

    await ctx.db.ref('feed_idempotency/tank-01/missing-cmd-key').set({
      command_id: 'feed-missing-1',
      state: 'committed',
      claim_token: 'tok-missing',
      created_at: ctx.clock.nowIso(),
    });

    const feedingRepo = new FeedingRepository(ctx.db);
    const service = new FeedingService(
      feedingRepo,
      new DeviceRepository(ctx.db),
      ctx.clock,
      true,
    );

    await expect(
      service.createCommand('tank-01', {
        idempotency_key: 'missing-cmd-key',
        source: 'manual',
      }),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'COMMAND_NOT_FOUND',
    });

    const allCommands = await ctx.db.ref('tanks/tank-01/feed_commands').get();
    expect(allCommands.exists()).toBe(false);

    const pending = await service.getPendingForDevice({
      deviceId: 'dev-01',
      tankId: 'tank-01',
    });
    expect(pending).toHaveLength(0);
  });
});
