import type { FeedingRepository } from '../repositories/feeding.repository';
import type { ReadingRepository } from '../repositories/reading.repository';
import type { TankRepository } from '../repositories/tank.repository';
import type {
  CalibrationRecord,
  FeedCommandRecord,
  MinuteAggregateBucket,
  MinuteSensorAggregate,
  StoredReading,
} from '../types';
import type { Clock } from '../utils/clock';

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const PH_CALIBRATION_TOLERANCE = 0.1;

export function toMinuteBucketIso(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  date.setUTCSeconds(0, 0);
  return date.toISOString().replace('.000Z', 'Z');
}

export function toMinuteBucketKey(bucketIso: string): string {
  return bucketIso.replace(/[:.]/g, '-');
}

function summarizeValues(
  values: number[],
  errorCount: number,
  missingCount: number,
): MinuteSensorAggregate {
  if (values.length === 0) {
    return {
      valid_count: 0,
      error_count: errorCount,
      missing_count: missingCount,
      avg: null,
      min: null,
      max: null,
    };
  }
  const sum = values.reduce((acc, v) => acc + v, 0);
  const avg = Number((sum / values.length).toFixed(4));
  const min = Math.min(...values);
  const max = Math.max(...values);
  return {
    valid_count: values.length,
    error_count: errorCount,
    missing_count: missingCount,
    avg,
    min,
    max,
  };
}

export class AnalyticsService {
  constructor(
    private readonly readingRepo: ReadingRepository,
    private readonly tankRepo: TankRepository,
    private readonly clock: Clock,
    private readonly feedingRepo?: FeedingRepository,
  ) {}

  async recordCalibration(
    tankId: string,
    input: {
      calibration_id: string;
      device_id?: string;
      standard_ph: number;
      measured_ph: number;
      calibrated_at?: string;
    },
    uid?: string,
  ): Promise<CalibrationRecord> {
    const deviation = Number(Math.abs(input.measured_ph - input.standard_ph).toFixed(4));
    const is_valid = deviation <= PH_CALIBRATION_TOLERANCE + 1e-9;
    const record: CalibrationRecord = {
      calibration_id: input.calibration_id,
      tank_id: tankId,
      device_id: input.device_id,
      standard_ph: input.standard_ph,
      measured_ph: input.measured_ph,
      deviation,
      is_valid,
      calibrated_at: input.calibrated_at ?? this.clock.nowIso(),
      calibrated_by: uid,
    };
    await this.tankRepo.saveCalibration(record);
    return record;
  }

  async listCalibrations(tankId: string): Promise<CalibrationRecord[]> {
    return this.tankRepo.listCalibrations(tankId);
  }

  async isCalibrationInvalid(tankId: string, calibrationId?: string | null): Promise<boolean> {
    if (!calibrationId) {
      return false;
    }
    const cal = await this.tankRepo.getCalibration(tankId, calibrationId);
    if (!cal) {
      return false;
    }
    return !cal.is_valid;
  }

  /**
   * Recomputes 1-minute UTC aggregate buckets idempotently from raw readings.
   * Unverified-time readings and backfilled readings are excluded from measured-time buckets
   * unless they have verified timestamps, and invalid/uncalibrated/missing samples are excluded
   * from avg/min/max statistics.
   */
  async computeMinuteAggregates(
    tankId: string,
    from?: string,
    to?: string,
  ): Promise<MinuteAggregateBucket[]> {
    const allReadings = await this.readingRepo.listAllForTank(tankId);
    const buckets = new Map<string, StoredReading[]>();

    for (const reading of allReadings) {
      if (!reading.measured_at) {
        continue; // Do not silently assign unverified timestamps to measured-time buckets
      }
      if (reading.quality_flags?.includes('backfilled')) {
        continue; // Separate backfilled readings for quality review
      }
      const bucketIso = toMinuteBucketIso(reading.measured_at);
      if (from && Date.parse(bucketIso) < Date.parse(toMinuteBucketIso(from))) {
        continue;
      }
      if (to && Date.parse(bucketIso) >= Date.parse(toMinuteBucketIso(to))) {
        continue;
      }
      const list = buckets.get(bucketIso) ?? [];
      list.push(reading);
      buckets.set(bucketIso, list);
    }

    const results: MinuteAggregateBucket[] = [];
    for (const [bucketStart, readings] of buckets.entries()) {
      const tempValues: number[] = [];
      let tempErr = 0;
      let tempMissing = 0;

      const phValues: number[] = [];
      let phErr = 0;
      let phMissing = 0;

      for (const r of readings) {
        if (r.temperature.status === 'ok' && r.temperature.value !== null) {
          tempValues.push(r.temperature.value);
        } else if (r.temperature.status === 'error') {
          tempErr += 1;
        } else {
          tempMissing += 1;
        }

        const phUncalibrated = r.quality_flags?.includes('uncalibrated') ?? false;
        if (r.ph.status === 'ok' && r.ph.value !== null && !phUncalibrated) {
          phValues.push(r.ph.value);
        } else if (r.ph.status === 'error' || phUncalibrated) {
          phErr += 1;
        } else {
          phMissing += 1;
        }
      }

      const bucket: MinuteAggregateBucket = {
        bucket_start: bucketStart,
        temperature: summarizeValues(tempValues, tempErr, tempMissing),
        ph: summarizeValues(phValues, phErr, phMissing),
      };

      await this.tankRepo.saveMinuteAggregate(
        tankId,
        toMinuteBucketKey(bucketStart),
        bucket,
      );
      results.push(bucket);
    }

    return results.sort((a, b) => (a.bucket_start < b.bucket_start ? -1 : 1));
  }

  async getMinuteAggregates(
    tankId: string,
    from?: string,
    to?: string,
  ): Promise<MinuteAggregateBucket[]> {
    return this.tankRepo.listMinuteAggregates(tankId, from, to);
  }

  formatAggregatesCsv(buckets: MinuteAggregateBucket[]): string {
    const header = [
      'bucket_start',
      'temp_valid_count',
      'temp_error_count',
      'temp_missing_count',
      'temp_avg',
      'temp_min',
      'temp_max',
      'ph_valid_count',
      'ph_error_count',
      'ph_missing_count',
      'ph_avg',
      'ph_min',
      'ph_max',
    ].join(',');

    const rows = buckets.map((b) =>
      [
        b.bucket_start,
        b.temperature.valid_count,
        b.temperature.error_count,
        b.temperature.missing_count,
        b.temperature.avg ?? '',
        b.temperature.min ?? '',
        b.temperature.max ?? '',
        b.ph.valid_count,
        b.ph.error_count,
        b.ph.missing_count,
        b.ph.avg ?? '',
        b.ph.min ?? '',
        b.ph.max ?? '',
      ].join(','),
    );

    return [header, ...rows].join('\n');
  }

  async getReadingsDataset(
    tankId: string,
    from?: string,
    to?: string,
  ): Promise<StoredReading[]> {
    const all = await this.readingRepo.listAllForTank(tankId);
    let filtered = all;
    if (from) {
      const fromMs = Date.parse(from);
      filtered = filtered.filter((r) => Date.parse(r.received_at) >= fromMs);
    }
    if (to) {
      const toMs = Date.parse(to);
      filtered = filtered.filter((r) => Date.parse(r.received_at) <= toMs);
    }
    return filtered.sort((a, b) => {
      if (a.received_at !== b.received_at) {
        return a.received_at < b.received_at ? -1 : 1;
      }
      return a.message_id < b.message_id ? -1 : a.message_id > b.message_id ? 1 : 0;
    });
  }

  formatReadingsCsv(readings: StoredReading[]): string {
    const header = [
      'tank_id',
      'device_id',
      'message_id',
      'measured_at',
      'received_at',
      'uptime_ms',
      'temperature_value',
      'temperature_status',
      'ph_value',
      'ph_status',
      'calibration_id',
      'quality_flags',
    ].join(',');

    const rows = readings.map((r) =>
      [
        r.tank_id,
        r.device_id,
        r.message_id,
        r.measured_at,
        r.received_at,
        r.uptime_ms,
        r.temperature.value,
        r.temperature.status,
        r.ph.value,
        r.ph.status,
        r.ph.calibration_id ?? null,
        (r.quality_flags ?? []).join('|'),
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    return [header, ...rows].join('\n');
  }

  async getFeedEventsDataset(
    tankId: string,
    from?: string,
    to?: string,
  ): Promise<FeedCommandRecord[]> {
    if (!this.feedingRepo) {
      return [];
    }
    return this.feedingRepo.listAllCommandsForTank(tankId, from, to);
  }

  formatFeedEventsCsv(commands: FeedCommandRecord[]): string {
    const header = [
      'tank_id',
      'command_id',
      'source',
      'created_at',
      'expires_at',
      'final_status',
      'reason',
      'reported_at',
    ].join(',');

    const rows = commands.map((c) =>
      [
        c.tank_id,
        c.command_id,
        c.source,
        c.created_at,
        c.expires_at,
        c.status,
        c.reason,
        c.reported_at,
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    return [header, ...rows].join('\n');
  }
}
