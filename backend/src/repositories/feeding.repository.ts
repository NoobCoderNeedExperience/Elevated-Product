import type { RtdbDatabase, TransactionResult } from '../config/firebase';
import type {
  FeedCommandRecord,
  FeedCommandStatus,
  FeedEventRecord,
  FeedingSchedule,
} from '../types';
import { ApiError } from '../utils/errors';
import { runTransaction, sha256Hex, stripNulls } from '../utils/rtdb';

export interface CreateCommandResult {
  created: boolean;
  command: FeedCommandRecord;
}

export interface RecordEventResult {
  duplicate: boolean;
  conflict: boolean;
  ignoredOutOfOrder: boolean;
  event: FeedEventRecord;
  command: FeedCommandRecord;
}

interface IdempotencyReservation {
  command_id: string;
  state: 'reserved' | 'committed';
  claim_token: string;
  created_at: string;
  payload_hash?: string;
}

interface StoredFeedEvent extends FeedEventRecord {
  payload_hash: string;
  applied_to_command: boolean;
}

const RESERVATION_STALE_MS = 5_000;

const TERMINAL_STATUSES = new Set<FeedCommandStatus>([
  'completed',
  'blocked',
  'failed',
  'expired',
  'duplicate',
]);

const STATUS_RANK: Record<FeedCommandStatus, number> = {
  pending: 0,
  accepted: 1,
  blocked: 2,
  completed: 2,
  failed: 2,
  expired: 2,
  duplicate: 2,
};

function restoreCommand(raw: Record<string, unknown>): FeedCommandRecord {
  return {
    schema_version: 1,
    command_id: String(raw.command_id ?? ''),
    device_id: String(raw.device_id ?? ''),
    tank_id: String(raw.tank_id ?? ''),
    type: 'feed_once',
    source: raw.source === 'schedule' ? 'schedule' : 'manual',
    idempotency_key: String(raw.idempotency_key ?? ''),
    status: (raw.status as FeedCommandStatus) ?? 'pending',
    reason: typeof raw.reason === 'string' ? raw.reason : null,
    created_at: String(raw.created_at ?? ''),
    expires_at: String(raw.expires_at ?? ''),
    reported_at: typeof raw.reported_at === 'string' ? raw.reported_at : null,
    received_at: typeof raw.received_at === 'string' ? raw.received_at : null,
  };
}

export class FeedingRepository {
  constructor(private readonly db: RtdbDatabase) {}

  /**
   * Transaction boundary for command creation & idempotency:
   * 1. Atomically reserve `feed_idempotency/{tank_id}/{idempotency_key}` with
   *    `state: 'reserved'` and a per-attempt `claim_token` only when no record exists.
   * 2. Only the reservation winner writes `tanks/{tank_id}/feed_commands/{command_id}`
   *    with `published: false`, then atomically commits `feed_idempotency` iff
   *    `claim_token` still matches (fencing out any stale claimant).
   * 3. Only after `feed_idempotency` is committed is `published: true` set on the
   *    command; `GET /pending` never exposes an unpublished command unless
   *    `feed_idempotency` confirms `state === 'committed'` for that `command_id`.
   * 4. A live reservation (`< RESERVATION_STALE_MS` with no command yet) is never
   *    taken over. A stale reservation without a written command may be taken over
   *    atomically; if a command already exists, it is promoted to `committed` and returned.
   */
  async createCommandWithIdempotency(
    command: FeedCommandRecord,
    claimToken: string,
  ): Promise<CreateCommandResult> {
    const idemRef = this.db.ref(
      `feed_idempotency/${command.tank_id}/${command.idempotency_key}`,
    );
    const payloadHash = sha256Hex(
      JSON.stringify({
        tank_id: command.tank_id,
        device_id: command.device_id,
        type: command.type,
        source: command.source,
      }),
    );

    const tx = await idemRef.transaction((currentData) => {
      if (currentData === null || currentData === undefined) {
        return {
          command_id: command.command_id,
          state: 'reserved',
          claim_token: claimToken,
          created_at: command.created_at,
          payload_hash: payloadHash,
        } satisfies IdempotencyReservation;
      }
      return undefined;
    });

    if (tx.committed) {
      return this.writeAndCommitCommand(command, claimToken, payloadHash, idemRef);
    }

    return this.resolveExistingReservation(
      command,
      claimToken,
      payloadHash,
      idemRef,
      tx.snapshot.val() as Partial<IdempotencyReservation> | null,
    );
  }

  private async markCommandPublished(tankId: string, commandId: string): Promise<void> {
    const cmdRef = this.db.ref(`tanks/${tankId}/feed_commands/${commandId}`);
    const tx = await runTransaction(cmdRef, (currentData) => {
      if (!currentData || typeof currentData !== 'object') {
        return undefined;
      }
      const cur = currentData as Record<string, unknown>;
      if (cur.published === true) {
        return cur;
      }
      return {
        ...cur,
        published: true,
      };
    });
    if (!tx.committed) {
      throw new ApiError(
        500,
        'COMMAND_NOT_FOUND',
        'Committed idempotency key is missing its command',
      );
    }
  }

  private async deleteUnpublishedCommand(
    cmdRef: ReturnType<RtdbDatabase['ref']>,
  ): Promise<void> {
    await runTransaction(cmdRef, (currentData) => {
      const cur = currentData as { published?: boolean } | null;
      if (cur && cur.published === false) {
        return null;
      }
      return undefined;
    }).catch(() => undefined);
  }

  private async cleanupUncommittedAttempt(
    idemRef: ReturnType<RtdbDatabase['ref']>,
    cmdRef: ReturnType<RtdbDatabase['ref']>,
    claimToken: string,
    commandId: string,
  ): Promise<void> {
    const releaseTx = await runTransaction(idemRef, (currentData) => {
      const cur = currentData as Partial<IdempotencyReservation> | null;
      if (cur && cur.claim_token === claimToken && cur.state === 'reserved') {
        return null;
      }
      return undefined;
    }).catch(() => null);

    if (!releaseTx) {
      // Could not confirm whether the reservation was committed; never delete a potentially committed command.
      return;
    }

    const currentRes = releaseTx.snapshot.val() as Partial<IdempotencyReservation> | null;
    const ownsCommittedReservation =
      !releaseTx.committed &&
      currentRes?.state === 'committed' &&
      currentRes.command_id === commandId;

    if (ownsCommittedReservation) {
      return;
    }

    await this.deleteUnpublishedCommand(cmdRef);
  }

  private async resolveCommittedReservation(
    tankId: string,
    commandId: string | undefined,
    expectedPayloadHash?: string,
  ): Promise<CreateCommandResult> {
    if (!commandId) {
      throw new ApiError(
        500,
        'COMMAND_NOT_FOUND',
        'Committed idempotency key is missing its command',
      );
    }
    const existingCmd = await this.getCommand(tankId, commandId);
    if (!existingCmd) {
      throw new ApiError(
        500,
        'COMMAND_NOT_FOUND',
        'Committed idempotency key is missing its command',
      );
    }
    if (expectedPayloadHash) {
      const existingHash = sha256Hex(
        JSON.stringify({
          tank_id: existingCmd.tank_id,
          device_id: existingCmd.device_id,
          type: existingCmd.type,
          source: existingCmd.source,
        }),
      );
      if (existingHash !== expectedPayloadHash) {
        throw new ApiError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'idempotency_key already exists with a different payload',
        );
      }
    }
    await this.markCommandPublished(tankId, existingCmd.command_id);
    return { created: false, command: existingCmd };
  }

  private async writeAndCommitCommand(
    command: FeedCommandRecord,
    claimToken: string,
    payloadHash: string,
    idemRef: ReturnType<RtdbDatabase['ref']>,
  ): Promise<CreateCommandResult> {
    const cmdRef = this.db.ref(
      `tanks/${command.tank_id}/feed_commands/${command.command_id}`,
    );
    let commitTx: TransactionResult;
    try {
      await cmdRef.set(stripNulls({ ...command, published: false }));
      commitTx = await runTransaction(idemRef, (currentData) => {
        const cur = currentData as Partial<IdempotencyReservation> | null;
        if (!cur || cur.claim_token !== claimToken) {
          return undefined;
        }
        if (cur.state === 'committed') {
          return cur;
        }
        return {
          ...cur,
          state: 'committed',
        };
      });
    } catch (err) {
      await this.cleanupUncommittedAttempt(idemRef, cmdRef, claimToken, command.command_id);
      throw err;
    }

    if (!commitTx.committed) {
      let currentRes = commitTx.snapshot.val() as Partial<IdempotencyReservation> | null;
      if (!currentRes || (currentRes.claim_token === claimToken && currentRes.state === 'reserved')) {
        commitTx = await runTransaction(idemRef, (currentData) => {
          const cur = currentData as Partial<IdempotencyReservation> | null;
          if (!cur || cur.claim_token !== claimToken) {
            return undefined;
          }
          if (cur.state === 'committed') {
            return cur;
          }
          return {
            ...cur,
            state: 'committed',
          };
        });
        currentRes = commitTx.snapshot.val() as Partial<IdempotencyReservation> | null;
      }
      if (commitTx.committed) {
        await this.markCommandPublished(command.tank_id, command.command_id);
        return { created: true, command };
      }
      if (currentRes?.state === 'committed' && currentRes.command_id === command.command_id) {
        await this.markCommandPublished(command.tank_id, command.command_id);
        return { created: false, command };
      }

      await this.deleteUnpublishedCommand(cmdRef);

      if (currentRes?.state === 'committed') {
        return this.resolveCommittedReservation(
          command.tank_id,
          currentRes.command_id,
          payloadHash,
        );
      }
      throw new ApiError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Stale reservation was superseded by another request',
      );
    }

    await this.markCommandPublished(command.tank_id, command.command_id);
    return { created: true, command };
  }

  private async resolveExistingReservation(
    command: FeedCommandRecord,
    claimToken: string,
    payloadHash: string,
    idemRef: ReturnType<RtdbDatabase['ref']>,
    initialSnapVal: Partial<IdempotencyReservation> | null,
  ): Promise<CreateCommandResult> {
    let existingRes = initialSnapVal;
    if (!existingRes) {
      const snap = await idemRef.get();
      existingRes = snap.val() as Partial<IdempotencyReservation> | null;
    }
    if (!existingRes) {
      throw new ApiError(
        409,
        'IDEMPOTENCY_IN_FLIGHT',
        'Idempotency key reservation state is unavailable',
      );
    }

    if (existingRes.payload_hash && existingRes.payload_hash !== payloadHash) {
      throw new ApiError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'idempotency_key already exists with a different payload',
      );
    }

    if (existingRes.state === 'committed') {
      return this.resolveCommittedReservation(
        command.tank_id,
        existingRes.command_id,
        payloadHash,
      );
    }

    if (existingRes.state === 'reserved' && existingRes.command_id) {
      const existingCmd = await this.getCommand(command.tank_id, existingRes.command_id);
      if (existingCmd) {
        const promoteTx = await runTransaction(idemRef, (currentData) => {
          const cur = currentData as Partial<IdempotencyReservation> | null;
          if (
            cur &&
            cur.command_id === existingRes.command_id &&
            cur.claim_token === existingRes.claim_token &&
            cur.state === 'reserved'
          ) {
            return { ...cur, state: 'committed' };
          }
          return undefined;
        });

        if (promoteTx.committed) {
          await this.markCommandPublished(command.tank_id, existingCmd.command_id);
          return { created: false, command: existingCmd };
        }

        const afterPromote = promoteTx.snapshot.val() as Partial<IdempotencyReservation> | null;
        if (afterPromote?.state === 'committed') {
          return this.resolveCommittedReservation(
            command.tank_id,
            afterPromote.command_id,
            payloadHash,
          );
        }
        throw new ApiError(
          409,
          'IDEMPOTENCY_IN_FLIGHT',
          'Idempotency key reservation is currently in-flight',
        );
      }

      const isStale =
        Boolean(existingRes.created_at) &&
        Date.parse(command.created_at) - Date.parse(existingRes.created_at!) >=
          RESERVATION_STALE_MS;
      if (!isStale) {
        throw new ApiError(
          409,
          'IDEMPOTENCY_IN_FLIGHT',
          'Idempotency key reservation is currently in-flight',
        );
      }

      const takeoverTx = await runTransaction(idemRef, (currentData) => {
        const cur = currentData as Partial<IdempotencyReservation> | null;
        if (!cur || cur.state !== 'reserved' || cur.claim_token !== existingRes.claim_token) {
          return undefined;
        }
        return {
          command_id: command.command_id,
          state: 'reserved',
          claim_token: claimToken,
          created_at: command.created_at,
          payload_hash: payloadHash,
        } satisfies IdempotencyReservation;
      });

      if (takeoverTx.committed) {
        return this.writeAndCommitCommand(command, claimToken, payloadHash, idemRef);
      }

      const afterTakeover = takeoverTx.snapshot.val() as Partial<IdempotencyReservation> | null;
      if (afterTakeover?.state === 'committed') {
        return this.resolveCommittedReservation(
          command.tank_id,
          afterTakeover.command_id,
          payloadHash,
        );
      }
    }

    throw new ApiError(
      409,
      'IDEMPOTENCY_IN_FLIGHT',
      'Idempotency key reservation is currently in-flight',
    );
  }

  async listAllCommandsForTank(tankId: string, from?: string, to?: string): Promise<FeedCommandRecord[]> {
    let query = this.db.ref(`tanks/${tankId}/feed_commands`).orderByChild('created_at');
    if (from) {
      query = query.startAt(from);
    }
    if (to) {
      query = query.endAt(to);
    }
    const snap = await query.get();
    if (!snap.exists()) {
      return [];
    }
    const map = snap.val() as Record<string, Record<string, unknown>>;
    let items = Object.values(map)
      .filter((raw) => raw.published !== false)
      .map(restoreCommand);

    if (from) {
      const fromMs = Date.parse(from);
      items = items.filter((c) => Date.parse(c.created_at) >= fromMs);
    }
    if (to) {
      const toMs = Date.parse(to);
      items = items.filter((c) => Date.parse(c.created_at) <= toMs);
    }

    return items.sort((a, b) => {
      if (a.created_at !== b.created_at) {
        return a.created_at < b.created_at ? -1 : 1;
      }
      return a.command_id < b.command_id ? -1 : a.command_id > b.command_id ? 1 : 0;
    });
  }

  async listCommandsByTank(
    tankId: string,
    options: { from?: string; to?: string; limit: number; cursor?: string },
  ): Promise<{ items: FeedCommandRecord[]; next_cursor: string | null }> {
    let items = await this.listAllCommandsForTank(tankId, options.from, options.to);

    if (options.cursor) {
      try {
        const parsed = JSON.parse(
          Buffer.from(options.cursor, 'base64url').toString('utf8'),
        ) as { c?: string; id?: string };
        if (typeof parsed.c === 'string' && typeof parsed.id === 'string') {
          items = items.filter(
            (item) =>
              item.created_at > parsed.c! ||
              (item.created_at === parsed.c! && item.command_id > parsed.id!),
          );
        }
      } catch {
        // Ignore malformed cursor
      }
    }

    const page = items.slice(0, options.limit);
    const hasMore = items.length > options.limit;
    const last = page[page.length - 1];
    const next_cursor =
      hasMore && last
        ? Buffer.from(
            JSON.stringify({ c: last.created_at, id: last.command_id }),
            'utf8',
          ).toString('base64url')
        : null;

    return { items: page, next_cursor };
  }

  async getCommand(tankId: string, commandId: string): Promise<FeedCommandRecord | null> {
    const snap = await this.db.ref(`tanks/${tankId}/feed_commands/${commandId}`).get();
    if (!snap.exists()) {
      return null;
    }
    return restoreCommand(snap.val() as Record<string, unknown>);
  }

  async listPendingForDevice(
    tankId: string,
    deviceId: string,
    nowIso: string,
  ): Promise<FeedCommandRecord[]> {
    const snap = await this.db.ref(`tanks/${tankId}/feed_commands`).get();
    if (!snap.exists()) {
      return [];
    }
    const map = snap.val() as Record<string, Record<string, unknown>>;
    const nowMs = Date.parse(nowIso);
    const candidates = Object.values(map)
      .map((raw) => ({ raw, cmd: restoreCommand(raw) }))
      .filter(
        ({ cmd }) =>
          cmd.device_id === deviceId &&
          cmd.status === 'pending' &&
          Date.parse(cmd.expires_at) > nowMs,
      );

    const visible: FeedCommandRecord[] = [];
    for (const { raw, cmd } of candidates) {
      if (raw.published === true) {
        visible.push(cmd);
        continue;
      }
      if (cmd.idempotency_key) {
        const idemSnap = await this.db
          .ref(`feed_idempotency/${tankId}/${cmd.idempotency_key}`)
          .get();
        if (idemSnap.exists()) {
          const idem = idemSnap.val() as Partial<IdempotencyReservation>;
          if (idem.state === 'committed' && idem.command_id === cmd.command_id) {
            visible.push(cmd);
          }
        }
      }
    }

    return visible.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  }

  /**
   * Recoverable event recording:
   * 1. Atomically record the event in `feed_events/{tank_id}/{command_id}/{event_id}`
   *    with `payload_hash` and `applied_to_command: false`.
   * 2. If the same `event_id` already exists with a different `payload_hash`, return
   *    `conflict: true` (409).
   * 3. If it already exists with the same `payload_hash` AND `applied_to_command: true`,
   *    return `duplicate: true` (200).
   * 4. If `applied_to_command` is still `false` (prior command update failed), proceed
   *    to reconcile the command status via monotonic transaction, then set
   *    `applied_to_command: true`.
   */
  async recordEvent(
    tankId: string,
    commandId: string,
    event: FeedEventRecord,
  ): Promise<RecordEventResult | null> {
    const cmd = await this.getCommand(tankId, commandId);
    if (!cmd) {
      return null;
    }

    const payloadHash = sha256Hex(
      JSON.stringify({
        status: event.status,
        reason: event.reason,
        reported_at: event.reported_at,
        uptime_ms: event.uptime_ms,
      }),
    );

    const eventRef = this.db.ref(`feed_events/${tankId}/${commandId}/${event.event_id}`);
    const storedEvent: StoredFeedEvent = {
      ...event,
      payload_hash: payloadHash,
      applied_to_command: false,
    };

    const tx = await eventRef.transaction((currentData) => {
      if (currentData !== null && currentData !== undefined) {
        return undefined;
      }
      return stripNulls(storedEvent);
    });

    let isDuplicate = false;
    if (!tx.committed) {
      const existing = tx.snapshot.val() as Partial<StoredFeedEvent>;
      if (existing.payload_hash && existing.payload_hash !== payloadHash) {
        return {
          duplicate: false,
          conflict: true,
          ignoredOutOfOrder: false,
          event,
          command: cmd,
        };
      }
      if (existing.applied_to_command === true) {
        return {
          duplicate: true,
          conflict: false,
          ignoredOutOfOrder: false,
          event: {
            event_id: String(existing.event_id ?? event.event_id),
            command_id: String(existing.command_id ?? commandId),
            device_id: String(existing.device_id ?? event.device_id),
            tank_id: String(existing.tank_id ?? tankId),
            status: (existing.status as FeedEventRecord['status']) ?? event.status,
            reason: existing.reason ?? null,
            reported_at: existing.reported_at ?? null,
            uptime_ms: existing.uptime_ms ?? null,
            received_at: String(existing.received_at ?? event.received_at),
          },
          command: cmd,
        };
      }
      // Existing identical event has applied_to_command === false -> reconcile command status!
      isDuplicate = true;
    }

    let ignoredOutOfOrder = false;
    let missingCommand = false;
    const cmdRef = this.db.ref(`tanks/${tankId}/feed_commands/${commandId}`);
    const cmdTx = await runTransaction(cmdRef, (currentData) => {
      ignoredOutOfOrder = false;
      missingCommand = false;
      if (!currentData || typeof currentData !== 'object') {
        missingCommand = true;
        return undefined;
      }
      const current = restoreCommand(currentData as Record<string, unknown>);
      if (
        TERMINAL_STATUSES.has(current.status) ||
        STATUS_RANK[event.status] < STATUS_RANK[current.status]
      ) {
        ignoredOutOfOrder = true;
        return undefined;
      }
      const next: FeedCommandRecord = {
        ...current,
        status: event.status,
        reason: event.reason,
        reported_at: event.reported_at,
        received_at: event.received_at,
      };
      return stripNulls(next);
    });

    if (!cmdTx.committed && !ignoredOutOfOrder) {
      if (missingCommand || !cmdTx.snapshot.exists()) {
        return null;
      }
      throw new ApiError(
        500,
        'COMMAND_UPDATE_ABORTED',
        'Failed to apply event to feed command',
      );
    }

    await eventRef.update({ applied_to_command: true });

    const finalCmd = cmdTx.snapshot.val()
      ? restoreCommand(cmdTx.snapshot.val() as Record<string, unknown>)
      : cmd;

    return {
      duplicate: isDuplicate,
      conflict: false,
      ignoredOutOfOrder,
      event,
      command: finalCmd,
    };
  }

  async getSchedule(tankId: string): Promise<FeedingSchedule | null> {
    const snap = await this.db.ref(`tanks/${tankId}/feeding_schedule`).get();
    if (!snap.exists()) {
      return null;
    }
    return snap.val() as FeedingSchedule;
  }

  async saveSchedule(tankId: string, schedule: FeedingSchedule): Promise<void> {
    await this.db.ref(`tanks/${tankId}/feeding_schedule`).set(stripNulls(schedule));
  }

  async listTanksWithSchedules(): Promise<string[]> {
    const snap = await this.db.ref('tanks').get();
    if (!snap.exists()) {
      return [];
    }
    const tanks = snap.val() as Record<string, { feeding_schedule?: unknown }>;
    return Object.entries(tanks)
      .filter(([, data]) => Boolean(data?.feeding_schedule))
      .map(([tankId]) => tankId);
  }

  async claimScheduleOccurrence(
    tankId: string,
    occurrenceKey: string,
    commandId: string,
    claimToken: string,
    claimedAt: string,
  ): Promise<boolean> {
    const ref = this.db.ref(`feeding_occurrences/${tankId}/${occurrenceKey}`);
    const tx = await ref.transaction((currentData) => {
      if (currentData !== null && currentData !== undefined) {
        return undefined;
      }
      return {
        command_id: commandId,
        claim_token: claimToken,
        claimed_at: claimedAt,
      };
    });
    return tx.committed;
  }

  async releaseScheduleOccurrence(
    tankId: string,
    occurrenceKey: string,
    claimToken: string,
  ): Promise<void> {
    const ref = this.db.ref(`feeding_occurrences/${tankId}/${occurrenceKey}`);
    await runTransaction(ref, (currentData) => {
      const cur = currentData as { claim_token?: string } | null;
      if (cur && cur.claim_token === claimToken) {
        return null;
      }
      return undefined;
    });
  }
}
