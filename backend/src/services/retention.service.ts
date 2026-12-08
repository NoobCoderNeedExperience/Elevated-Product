import type { RtdbDatabase } from '../config/firebase';
import type { Clock } from '../utils/clock';

export const RETENTION_MONTHS = 12;

export interface RetentionCleanupOptions {
  dryRun: boolean;
  batchSize?: number;
  retentionMonths?: number;
  tankIds?: string[];
}

export interface TankCleanupSummary {
  tank_id: string;
  readings_expired: number;
  feed_commands_expired: number;
  feed_events_expired: number;
  idempotency_expired: number;
  occurrences_expired: number;
}

export interface RetentionCleanupReport {
  dry_run: boolean;
  cutoff_iso: string;
  tanks: TankCleanupSummary[];
  totals: {
    readings_expired: number;
    feed_commands_expired: number;
    feed_events_expired: number;
    idempotency_expired: number;
    occurrences_expired: number;
  };
}

export function computeCutoffIso(clock: Clock, retentionMonths = RETENTION_MONTHS): string {
  const cutoff = new Date(clock.now());
  cutoff.setUTCMonth(cutoff.getUTCMonth() - retentionMonths);
  return cutoff.toISOString();
}

async function collectKeys(db: RtdbDatabase, path: string, target: Set<string>): Promise<void> {
  const snap = await db.ref(path).get();
  if (!snap.exists()) return;
  const val = snap.val();
  if (val && typeof val === 'object') {
    for (const key of Object.keys(val as Record<string, unknown>)) {
      target.add(key);
    }
  }
}

async function discoverTankIds(db: RtdbDatabase): Promise<string[]> {
  const tankSet = new Set<string>();
  const devicesSnap = await db.ref('devices').get();
  if (devicesSnap.exists()) {
    const devices = devicesSnap.val() as Record<string, { tank_id?: string }>;
    for (const dev of Object.values(devices)) {
      if (dev?.tank_id) {
        tankSet.add(dev.tank_id);
      }
    }
  }
  await Promise.all([
    collectKeys(db, 'tank_members', tankSet),
    collectKeys(db, 'tanks', tankSet),
    collectKeys(db, 'feed_events', tankSet),
    collectKeys(db, 'feed_idempotency', tankSet),
    collectKeys(db, 'feeding_occurrences', tankSet),
  ]);
  return Array.from(tankSet).sort();
}

/**
 * Processes an indexed RTDB collection in bounded batches for both dry-run and execute.
 * Uses a `(timestamp, childKey)` cursor so entries sharing identical timestamps are
 * paginated deterministically across batches, and `startAt('')` skips records missing
 * the indexed timestamp without looping.
 */
async function processIndexedBatches(
  db: RtdbDatabase,
  path: string,
  orderByField: string,
  cutoffIso: string,
  dryRun: boolean,
  batchSize: number,
  onExpiredEntry?: (key: string) => Promise<void>,
): Promise<number> {
  let count = 0;
  let cursorTs = '';
  let cursorKey: string | undefined = undefined;

  while (true) {
    const snap = await db
      .ref(path)
      .orderByChild(orderByField)
      .startAt(cursorTs, cursorKey)
      .endAt(cutoffIso)
      .limitToFirst(batchSize)
      .get();

    if (!snap.exists()) {
      break;
    }

    const rawEntries = Object.entries(snap.val() as Record<string, Record<string, unknown>>);
    if (rawEntries.length === 0) {
      break;
    }

    rawEntries.sort(([keyA, valA], [keyB, valB]) => {
      const tsA = typeof valA?.[orderByField] === 'string' ? (valA[orderByField] as string) : '';
      const tsB = typeof valB?.[orderByField] === 'string' ? (valB[orderByField] as string) : '';
      if (tsA !== tsB) {
        return tsA < tsB ? -1 : 1;
      }
      return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
    });

    let reachedCutoff = false;
    let lastTs = cursorTs;
    let lastKey = '';

    for (const [key, val] of rawEntries) {
      const ts = val?.[orderByField];
      lastKey = key;
      if (typeof ts !== 'string') {
        continue;
      }
      lastTs = ts;
      if (ts >= cutoffIso) {
        reachedCutoff = true;
        break;
      }

      if (onExpiredEntry) {
        await onExpiredEntry(key);
      }
      if (!dryRun) {
        await db.ref(`${path}/${key}`).remove();
      }
      count += 1;
    }

    if (reachedCutoff || rawEntries.length < batchSize) {
      break;
    }

    cursorTs = lastTs;
    cursorKey = `${lastKey}\u0000`;
  }

  return count;
}

async function cleanupOrphanFeedEvents(
  db: RtdbDatabase,
  tankId: string,
  cutoffIso: string,
  dryRun: boolean,
  batchSize: number,
): Promise<number> {
  const snap = await db.ref(`feed_events/${tankId}`).get();
  if (!snap.exists()) {
    return 0;
  }
  const commandIds = Object.keys(snap.val() as Record<string, unknown>);
  let total = 0;
  for (const commandId of commandIds) {
    total += await processIndexedBatches(
      db,
      `feed_events/${tankId}/${commandId}`,
      'received_at',
      cutoffIso,
      dryRun,
      batchSize,
    );
  }
  return total;
}

export async function runRetentionCleanup(
  db: RtdbDatabase,
  clock: Clock,
  options: RetentionCleanupOptions,
): Promise<RetentionCleanupReport> {
  const retentionMonths = options.retentionMonths ?? RETENTION_MONTHS;
  const batchSize = options.batchSize ?? 100;
  const cutoffIso = computeCutoffIso(clock, retentionMonths);
  const tankIds = options.tankIds ?? (await discoverTankIds(db));

  const tanks: TankCleanupSummary[] = [];
  let totalReadings = 0;
  let totalCommands = 0;
  let totalEvents = 0;
  let totalIdempotency = 0;
  let totalOccurrences = 0;

  for (const tankId of tankIds) {
    const readingsExpired = await processIndexedBatches(
      db,
      `tanks/${tankId}/readings`,
      'received_at',
      cutoffIso,
      options.dryRun,
      batchSize,
    );

    let feedEventsExpired = 0;
    const commandsExpired = await processIndexedBatches(
      db,
      `tanks/${tankId}/feed_commands`,
      'created_at',
      cutoffIso,
      options.dryRun,
      batchSize,
      async (commandId) => {
        feedEventsExpired += await processIndexedBatches(
          db,
          `feed_events/${tankId}/${commandId}`,
          'received_at',
          cutoffIso,
          options.dryRun,
          batchSize,
        );
      },
    );

    // Also clean any remaining orphaned feed_events not linked to an active feed_command
    if (options.dryRun) {
      // In dry-run, avoid double-counting events already counted under feed_commands
      const orphanSnap = await db.ref(`feed_events/${tankId}`).get();
      if (orphanSnap.exists()) {
        const cmdsSnap = await db.ref(`tanks/${tankId}/feed_commands`).get();
        const existingCmds = cmdsSnap.exists()
          ? new Set(Object.keys(cmdsSnap.val() as Record<string, unknown>))
          : new Set<string>();
        for (const cmdId of Object.keys(orphanSnap.val() as Record<string, unknown>)) {
          if (!existingCmds.has(cmdId)) {
            feedEventsExpired += await processIndexedBatches(
              db,
              `feed_events/${tankId}/${cmdId}`,
              'received_at',
              cutoffIso,
              true,
              batchSize,
            );
          }
        }
      }
    } else {
      feedEventsExpired += await cleanupOrphanFeedEvents(
        db,
        tankId,
        cutoffIso,
        false,
        batchSize,
      );
    }

    const idempotencyExpired = await processIndexedBatches(
      db,
      `feed_idempotency/${tankId}`,
      'created_at',
      cutoffIso,
      options.dryRun,
      batchSize,
    );

    const occurrencesExpired = await processIndexedBatches(
      db,
      `feeding_occurrences/${tankId}`,
      'claimed_at',
      cutoffIso,
      options.dryRun,
      batchSize,
    );

    tanks.push({
      tank_id: tankId,
      readings_expired: readingsExpired,
      feed_commands_expired: commandsExpired,
      feed_events_expired: feedEventsExpired,
      idempotency_expired: idempotencyExpired,
      occurrences_expired: occurrencesExpired,
    });

    totalReadings += readingsExpired;
    totalCommands += commandsExpired;
    totalEvents += feedEventsExpired;
    totalIdempotency += idempotencyExpired;
    totalOccurrences += occurrencesExpired;
  }

  return {
    dry_run: options.dryRun,
    cutoff_iso: cutoffIso,
    tanks,
    totals: {
      readings_expired: totalReadings,
      feed_commands_expired: totalCommands,
      feed_events_expired: totalEvents,
      idempotency_expired: totalIdempotency,
      occurrences_expired: totalOccurrences,
    },
  };
}
