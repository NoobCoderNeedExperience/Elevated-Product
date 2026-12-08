import type { DeviceRepository } from '../repositories/device.repository';
import type { ListReadingsOptions, ReadingRepository } from '../repositories/reading.repository';
import type { LatestSensorState, LatestTankResponse, StoredLatestSensor } from '../types';
import type { Clock } from '../utils/clock';

const DEVICE_ONLINE_THRESHOLD_MS = 45_000;
const SENSOR_STALE_THRESHOLD_MS = 30_000;

export class TankService {
  constructor(
    private readonly readingRepo: ReadingRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly clock: Clock,
  ) {}

  async getLatest(tankId: string): Promise<LatestTankResponse> {
    const [latest, devices] = await Promise.all([
      this.readingRepo.getLatest(tankId),
      this.deviceRepo.findByTankId(tankId),
    ]);

    const nowMs = this.clock.now();
    const deviceOnline = devices.some((d) => {
      if (!d.last_seen_at) return false;
      const diff = nowMs - Date.parse(d.last_seen_at);
      return !Number.isNaN(diff) && diff <= DEVICE_ONLINE_THRESHOLD_MS;
    });

    return {
      tank_id: tankId,
      device_online: deviceOnline,
      temperature: this.formatSensor(latest?.temperature, 'degC', nowMs),
      ph: this.formatSensor(latest?.ph, 'pH', nowMs, true),
    };
  }

  private formatSensor(
    sensor: StoredLatestSensor | undefined,
    defaultUnit: 'degC' | 'pH',
    nowMs: number,
    includeCalibrationId = false,
  ): LatestSensorState {
    if (!sensor) {
      return {
        value: null,
        unit: defaultUnit,
        status: 'missing',
        error_code: null,
        is_stale: true,
        measured_at: null,
        received_at: null,
        time_unverified: true,
        ...(includeCalibrationId ? { calibration_id: null } : {}),
      };
    }

    const validTimestamp =
      sensor.last_valid_at ??
      (sensor.status === 'ok' ? sensor.measured_at ?? sensor.received_at : undefined);
    const rawValidMs = validTimestamp ? Date.parse(validTimestamp) : Number.NaN;
    const receivedMs = sensor.received_at ? Date.parse(sensor.received_at) : Number.NaN;
    const validMs =
      !Number.isNaN(rawValidMs) && !Number.isNaN(receivedMs)
        ? Math.min(rawValidMs, receivedMs)
        : rawValidMs;
    const isStale = Number.isNaN(validMs) || nowMs - validMs > SENSOR_STALE_THRESHOLD_MS;

    return {
      value: sensor.status === 'ok' && typeof sensor.value === 'number' ? sensor.value : null,
      unit: sensor.unit ?? defaultUnit,
      status: sensor.status ?? 'missing',
      error_code: sensor.error_code ?? null,
      is_stale: isStale,
      measured_at: sensor.measured_at ?? null,
      received_at: sensor.received_at ?? null,
      time_unverified: sensor.time_unverified ?? !sensor.measured_at,
      ...(includeCalibrationId ? { calibration_id: sensor.calibration_id ?? null } : {}),
    };
  }

  async getReadings(tankId: string, options: ListReadingsOptions) {
    const result = await this.readingRepo.listByTank(tankId, options);
    return {
      items: result.items.map((r) => ({
        device_id: r.device_id,
        message_id: r.message_id,
        measured_at: r.measured_at,
        received_at: r.received_at,
        uptime_ms: r.uptime_ms,
        temperature: r.temperature,
        ph: r.ph,
        quality_flags: r.quality_flags ?? [],
      })),
      next_cursor: result.next_cursor,
    };
  }
}
