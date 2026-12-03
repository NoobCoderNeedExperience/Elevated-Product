import type { RtdbDatabase } from '../config/firebase';
import type {
  PhReadingInput,
  QualityFlag,
  StoredLatestTank,
  StoredReading,
  TemperatureReadingInput,
} from '../types';
import { runTransaction, stripNulls } from '../utils/rtdb';

export interface CreateReadingResult {
  outcome: 'created' | 'duplicate' | 'conflict';
  reading: StoredReading;
}

export interface ReadingCursor {
  r: string;
  m: string;
}

export interface ListReadingsOptions {
  from?: string;
  to?: string;
  limit: number;
  cursor?: string;
}

export interface ListReadingsResult {
  items: StoredReading[];
  next_cursor: string | null;
}

function encodeCursor(cursor: ReadingCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeReadingCursor(raw: string): ReadingCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as ReadingCursor).r === 'string' &&
      typeof (parsed as ReadingCursor).m === 'string'
    ) {
      return parsed as ReadingCursor;
    }
    return null;
  } catch {
    return null;
  }
}

export function restoreStoredReading(raw: Record<string, unknown>): StoredReading {
  const tempRaw = (raw.temperature as Record<string, unknown> | undefined) ?? {};
  const phRaw = (raw.ph as Record<string, unknown> | undefined) ?? {};

  const temperature: TemperatureReadingInput = {
    value: typeof tempRaw.value === 'number' ? tempRaw.value : null,
    unit: 'degC',
    status: (tempRaw.status as TemperatureReadingInput['status']) ?? 'missing',
    error_code: typeof tempRaw.error_code === 'string' ? tempRaw.error_code : null,
  };

  const ph: PhReadingInput = {
    value: typeof phRaw.value === 'number' ? phRaw.value : null,
    unit: 'pH',
    status: (phRaw.status as PhReadingInput['status']) ?? 'missing',
    error_code: typeof phRaw.error_code === 'string' ? phRaw.error_code : null,
    calibration_id: typeof phRaw.calibration_id === 'string' ? phRaw.calibration_id : null,
  };

  return {
    schema_version: 1,
    message_id: String(raw.message_id ?? ''),
    device_id: String(raw.device_id ?? ''),
    tank_id: String(raw.tank_id ?? ''),
    uptime_ms: typeof raw.uptime_ms === 'number' ? raw.uptime_ms : null,
    measured_at: typeof raw.measured_at === 'string' ? raw.measured_at : null,
    received_at: String(raw.received_at ?? ''),
    payload_hash: String(raw.payload_hash ?? ''),
    quality_flags: Array.isArray(raw.quality_flags)
      ? (raw.quality_flags as QualityFlag[])
      : [],
    temperature,
    ph,
  };
}

export class ReadingRepository {
  constructor(private readonly db: RtdbDatabase) {}

  async createIfAbsent(
    tankId: string,
    messageId: string,
    record: StoredReading,
  ): Promise<CreateReadingResult> {
    const ref = this.db.ref(`tanks/${tankId}/readings/${messageId}`);
    const sanitized = stripNulls(record);

    const tx = await ref.transaction((currentData) => {
      if (currentData !== null && currentData !== undefined) {
        return undefined; // Abort: already exists
      }
      return sanitized;
    });

    if (tx.committed) {
      return { outcome: 'created', reading: record };
    }

    const existingRaw = tx.snapshot.val() as Record<string, unknown> | null;
    if (!existingRaw) {
      // Fallback read in case transaction aborted with empty snapshot
      const fallback = await ref.get();
      const val = fallback.val() as Record<string, unknown> | null;
      if (!val) {
        throw new Error('Transaction aborted without existing reading');
      }
      const restored = restoreStoredReading(val);
      return restored.payload_hash === record.payload_hash
        ? { outcome: 'duplicate', reading: restored }
        : { outcome: 'conflict', reading: restored };
    }

    const restored = restoreStoredReading(existingRaw);
    if (restored.payload_hash !== record.payload_hash) {
      return { outcome: 'conflict', reading: restored };
    }
    return { outcome: 'duplicate', reading: restored };
  }

  async getLatest(tankId: string): Promise<StoredLatestTank | null> {
    const snap = await this.db.ref(`tanks/${tankId}/latest`).get();
    if (!snap.exists()) {
      return null;
    }
    return snap.val() as StoredLatestTank;
  }

  async updateLatest(
    tankId: string,
    updater: (current: StoredLatestTank | null) => StoredLatestTank | null,
  ): Promise<void> {
    const ref = this.db.ref(`tanks/${tankId}/latest`);
    await runTransaction(ref, (currentData) => {
      const current = (currentData as StoredLatestTank | null) ?? null;
      const next = updater(current);
      if (!next) {
        return undefined;
      }
      return stripNulls(next);
    });
  }

  async listByTank(tankId: string, options: ListReadingsOptions): Promise<ListReadingsResult> {
    let query = this.db.ref(`tanks/${tankId}/readings`).orderByChild('received_at');

    const decodedCursor = options.cursor ? decodeReadingCursor(options.cursor) : null;
    const effectiveStart =
      decodedCursor && (!options.from || decodedCursor.r > options.from)
        ? decodedCursor.r
        : options.from;

    if (effectiveStart) {
      query = query.startAt(effectiveStart);
    }
    if (options.to) {
      query = query.endAt(options.to);
    }

    const snap = await query.get();
    if (!snap.exists()) {
      return { items: [], next_cursor: null };
    }

    const rawMap = snap.val() as Record<string, Record<string, unknown>>;
    let items = Object.values(rawMap).map(restoreStoredReading);

    if (options.from) {
      const fromMs = Date.parse(options.from);
      items = items.filter((item) => Date.parse(item.received_at) >= fromMs);
    }
    if (options.to) {
      const toMs = Date.parse(options.to);
      items = items.filter((item) => Date.parse(item.received_at) <= toMs);
    }

    items.sort((a, b) => {
      if (a.received_at !== b.received_at) {
        return a.received_at < b.received_at ? -1 : 1;
      }
      if (a.message_id !== b.message_id) {
        return a.message_id < b.message_id ? -1 : 1;
      }
      return 0;
    });

    if (decodedCursor) {
      items = items.filter(
        (item) =>
          item.received_at > decodedCursor.r ||
          (item.received_at === decodedCursor.r && item.message_id > decodedCursor.m),
      );
    }

    const page = items.slice(0, options.limit);
    const hasMore = items.length > options.limit;
    const lastItem = page[page.length - 1];
    const next_cursor =
      hasMore && lastItem
        ? encodeCursor({ r: lastItem.received_at, m: lastItem.message_id })
        : null;

    return { items: page, next_cursor };
  }

  async listAllForTank(tankId: string): Promise<StoredReading[]> {
    const snap = await this.db.ref(`tanks/${tankId}/readings`).get();
    if (!snap.exists()) {
      return [];
    }
    const rawMap = snap.val() as Record<string, Record<string, unknown>>;
    return Object.values(rawMap).map(restoreStoredReading);
  }
}
