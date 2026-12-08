import type { DeviceRepository } from '../repositories/device.repository';
import type { ReadingRepository } from '../repositories/reading.repository';
import type {
  QualityFlag,
  StoredLatestSensor,
  StoredLatestTank,
  StoredReading,
  TelemetryReadingPayload,
} from '../types';
import type { Clock } from '../utils/clock';
import { ApiError } from '../utils/errors';
import { sha256Hex } from '../utils/rtdb';
import type { AlertService } from './alert.service';
import type { AnalyticsService } from './analytics.service';

const BACKFILL_THRESHOLD_MS = 60_000;
const MAX_FUTURE_CLOCK_SKEW_MS = 60_000;

export interface IngestResult {
  statusCode: 200 | 201;
  message_id: string;
  received_at: string;
  duplicate: boolean;
}

export class TelemetryService {
  constructor(
    private readonly readingRepo: ReadingRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly analyticsService: AnalyticsService,
    private readonly alertService: AlertService,
    private readonly clock: Clock,
  ) {}

  async ingestReading(
    authDevice: { deviceId: string; tankId: string },
    payload: TelemetryReadingPayload,
  ): Promise<IngestResult> {
    if (payload.device_id !== authDevice.deviceId) {
      throw new ApiError(
        403,
        'DEVICE_IDENTITY_MISMATCH',
        'Payload device_id does not match authenticated device',
      );
    }
    if (payload.tank_id !== authDevice.tankId) {
      throw new ApiError(
        403,
        'TANK_MAPPING_MISMATCH',
        'Payload tank_id does not match device tank mapping',
      );
    }

    const canonicalPayload: TelemetryReadingPayload = {
      schema_version: 1,
      message_id: payload.message_id,
      device_id: payload.device_id,
      tank_id: payload.tank_id,
      uptime_ms: payload.uptime_ms,
      measured_at: payload.measured_at,
      temperature: {
        value: payload.temperature.value,
        unit: 'degC',
        status: payload.temperature.status,
        error_code: payload.temperature.error_code ?? null,
      },
      ph: {
        value: payload.ph.value,
        unit: 'pH',
        status: payload.ph.status,
        error_code: payload.ph.error_code ?? null,
        calibration_id: payload.ph.calibration_id ?? null,
      },
    };

    const payloadHash = sha256Hex(JSON.stringify(canonicalPayload));
    const receivedAt = this.clock.nowIso();
    const receivedMs = Date.parse(receivedAt);

    if (
      canonicalPayload.measured_at &&
      Date.parse(canonicalPayload.measured_at) - receivedMs > MAX_FUTURE_CLOCK_SKEW_MS
    ) {
      throw new ApiError(
        400,
        'INVALID_READING',
        'measured_at cannot be more than 60 seconds in the future',
      );
    }

    const phUncalibrated = await this.analyticsService.isCalibrationInvalid(
      authDevice.tankId,
      canonicalPayload.ph.calibration_id,
    );

    const currentLatest = await this.readingRepo.getLatest(authDevice.tankId);
    const existingMeasuredAt =
      currentLatest?.temperature?.measured_at ?? currentLatest?.ph?.measured_at;

    const isBackfilled = Boolean(
      canonicalPayload.measured_at &&
        ((existingMeasuredAt &&
          Date.parse(canonicalPayload.measured_at) < Date.parse(existingMeasuredAt)) ||
          Date.parse(receivedAt) - Date.parse(canonicalPayload.measured_at) >
            BACKFILL_THRESHOLD_MS),
    );

    const qualityFlags: QualityFlag[] = [];
    if (!canonicalPayload.measured_at) {
      qualityFlags.push('time_unverified');
    }
    if (
      canonicalPayload.temperature.status === 'missing' ||
      canonicalPayload.ph.status === 'missing'
    ) {
      qualityFlags.push('missing');
    }
    if (
      canonicalPayload.temperature.status === 'error' ||
      canonicalPayload.ph.status === 'error'
    ) {
      qualityFlags.push('invalid');
    }
    if (phUncalibrated) {
      qualityFlags.push('uncalibrated');
    }
    if (isBackfilled) {
      qualityFlags.push('backfilled');
    }

    const storedRecord: StoredReading = {
      ...canonicalPayload,
      received_at: receivedAt,
      payload_hash: payloadHash,
      quality_flags: qualityFlags,
    };

    const createResult = await this.readingRepo.createIfAbsent(
      authDevice.tankId,
      canonicalPayload.message_id,
      storedRecord,
    );

    if (createResult.outcome === 'conflict') {
      throw new ApiError(
        409,
        'MESSAGE_ID_CONFLICT',
        'message_id already exists with a different payload',
      );
    }

    if (createResult.outcome === 'duplicate') {
      return {
        statusCode: 200,
        message_id: canonicalPayload.message_id,
        received_at: createResult.reading.received_at,
        duplicate: true,
      };
    }

    // New reading accepted -> update device last_seen_at, latest state, and alerts
    await this.deviceRepo.updateLastSeen(
      authDevice.deviceId,
      authDevice.tankId,
      receivedAt,
    );

    await this.readingRepo.updateLatest(authDevice.tankId, (current) => {
      const next: StoredLatestTank = {
        tank_id: authDevice.tankId,
        temperature: this.mergeSensorLatest(
          current?.temperature,
          {
            value: canonicalPayload.temperature.value ?? undefined,
            unit: 'degC',
            status: canonicalPayload.temperature.status,
            error_code: canonicalPayload.temperature.error_code ?? undefined,
            measured_at: canonicalPayload.measured_at ?? undefined,
            received_at: receivedAt,
            time_unverified: !canonicalPayload.measured_at,
          },
          canonicalPayload.temperature.status === 'ok',
        ),
        ph: this.mergeSensorLatest(
          current?.ph,
          {
            value: canonicalPayload.ph.value ?? undefined,
            unit: 'pH',
            status: canonicalPayload.ph.status,
            error_code: canonicalPayload.ph.error_code ?? undefined,
            calibration_id: canonicalPayload.ph.calibration_id ?? undefined,
            measured_at: canonicalPayload.measured_at ?? undefined,
            received_at: receivedAt,
            time_unverified: !canonicalPayload.measured_at,
          },
          canonicalPayload.ph.status === 'ok' && !phUncalibrated,
        ),
      };
      return next;
    });

    await this.alertService.evaluateTelemetry(canonicalPayload, phUncalibrated);

    if (canonicalPayload.measured_at && !isBackfilled) {
      await this.analyticsService.computeMinuteAggregates(
        authDevice.tankId,
        canonicalPayload.measured_at,
        new Date(Date.parse(canonicalPayload.measured_at) + 60_000).toISOString(),
      );
    }

    return {
      statusCode: 201,
      message_id: canonicalPayload.message_id,
      received_at: receivedAt,
      duplicate: false,
    };
  }

  private capValidTimestamp(measuredAt?: string, receivedAt?: string): string | undefined {
    if (!measuredAt) {
      return receivedAt;
    }
    if (!receivedAt) {
      return measuredAt;
    }
    return Date.parse(measuredAt) > Date.parse(receivedAt) ? receivedAt : measuredAt;
  }

  private mergeSensorLatest(
    existing: StoredLatestSensor | undefined,
    incoming: StoredLatestSensor,
    isIncomingValid: boolean,
  ): StoredLatestSensor {
    const incomingValidAt = this.capValidTimestamp(incoming.measured_at, incoming.received_at);
    if (!existing) {
      return {
        ...incoming,
        last_valid_at: isIncomingValid ? incomingValidAt : undefined,
      };
    }

    // Delayed reading with older measured_at must NOT overwrite newer latest state
    if (
      incoming.measured_at &&
      existing.measured_at &&
      Date.parse(incoming.measured_at) < Date.parse(existing.measured_at)
    ) {
      return existing;
    }

    const lastValidAt = isIncomingValid ? incomingValidAt : existing.last_valid_at;

    return {
      ...incoming,
      last_valid_at: lastValidAt,
    };
  }
}
