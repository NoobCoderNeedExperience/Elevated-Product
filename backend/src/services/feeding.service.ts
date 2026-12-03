import crypto from 'node:crypto';
import type { DeviceRepository } from '../repositories/device.repository';
import type { FeedingRepository } from '../repositories/feeding.repository';
import type {
  FeedCommandRecord,
  FeedCommandStatus,
  FeedEventRecord,
  FeedingSchedule,
} from '../types';
import type { Clock } from '../utils/clock';
import { ApiError } from '../utils/errors';

const COMMAND_TTL_MS = 10_000;

export function formatHoChiMinhDateAndTime(nowMs: number): {
  localDate: string;
  hhMm: string;
  isoWeekday: number;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(new Date(nowMs));

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const localDate = `${get('year')}-${get('month')}-${get('day')}`;
  const hhMm = `${get('hour')}:${get('minute')}`;
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  const isoWeekday = weekdayMap[get('weekday')] ?? 1;
  return { localDate, hhMm, isoWeekday };
}

export class FeedingService {
  constructor(
    private readonly feedingRepo: FeedingRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly clock: Clock,
    private readonly enabled: boolean,
  ) {}

  private assertEnabled(): void {
    if (!this.enabled) {
      throw new ApiError(
        503,
        'FEEDING_DISABLED',
        'Feeding feature is currently disabled in this environment',
      );
    }
  }

  async createCommand(
    tankId: string,
    input: { idempotency_key: string; source: 'manual' | 'schedule' },
  ): Promise<{ created: boolean; command: FeedCommandRecord }> {
    this.assertEnabled();

    const devices = await this.deviceRepo.findByTankId(tankId);
    const device = devices[0];
    if (!device) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'No device is mapped to this tank');
    }

    const nowMs = this.clock.now();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + COMMAND_TTL_MS).toISOString();
    const commandId = `feed-${crypto.randomUUID().slice(0, 12)}`;
    const claimToken = crypto.randomUUID();

    const record: FeedCommandRecord = {
      schema_version: 1,
      command_id: commandId,
      device_id: device.device_id,
      tank_id: tankId,
      type: 'feed_once',
      source: input.source,
      idempotency_key: input.idempotency_key,
      status: 'pending',
      reason: null,
      created_at: createdAt,
      expires_at: expiresAt,
      reported_at: null,
      received_at: null,
    };

    return this.feedingRepo.createCommandWithIdempotency(record, claimToken);
  }

  async getCommand(tankId: string, commandId: string): Promise<FeedCommandRecord> {
    this.assertEnabled();
    const cmd = await this.feedingRepo.getCommand(tankId, commandId);
    if (!cmd) {
      throw new ApiError(404, 'COMMAND_NOT_FOUND', 'Feed command not found');
    }
    return cmd;
  }

  async listCommands(
    tankId: string,
    options: { from?: string; to?: string; limit: number; cursor?: string },
  ): Promise<{ items: FeedCommandRecord[]; next_cursor: string | null }> {
    this.assertEnabled();
    return this.feedingRepo.listCommandsByTank(tankId, options);
  }

  async getPendingForDevice(authDevice: {
    deviceId: string;
    tankId: string;
  }): Promise<FeedCommandRecord[]> {
    this.assertEnabled();
    return this.feedingRepo.listPendingForDevice(
      authDevice.tankId,
      authDevice.deviceId,
      this.clock.nowIso(),
    );
  }

  async recordDeviceEvent(
    authDevice: { deviceId: string; tankId: string },
    commandId: string,
    input: {
      event_id: string;
      status: Exclude<FeedCommandStatus, 'pending'>;
      reason: string | null;
      reported_at: string | null;
      uptime_ms: number | null;
    },
  ) {
    this.assertEnabled();
    const cmd = await this.feedingRepo.getCommand(authDevice.tankId, commandId);
    if (!cmd) {
      throw new ApiError(404, 'COMMAND_NOT_FOUND', 'Feed command not found');
    }
    if (cmd.device_id !== authDevice.deviceId) {
      throw new ApiError(403, 'DEVICE_NOT_ALLOWED', 'Command belongs to a different device');
    }

    const event: FeedEventRecord = {
      event_id: input.event_id,
      command_id: commandId,
      device_id: authDevice.deviceId,
      tank_id: authDevice.tankId,
      status: input.status,
      reason: input.reason ?? null,
      reported_at: input.reported_at ?? null,
      uptime_ms: input.uptime_ms ?? null,
      received_at: this.clock.nowIso(),
    };

    const result = await this.feedingRepo.recordEvent(authDevice.tankId, commandId, event);
    if (!result) {
      throw new ApiError(404, 'COMMAND_NOT_FOUND', 'Feed command not found');
    }
    if (result.conflict) {
      throw new ApiError(
        409,
        'EVENT_ID_CONFLICT',
        'event_id already exists with a different payload',
      );
    }
    return result;
  }

  async getSchedule(tankId: string): Promise<FeedingSchedule | null> {
    this.assertEnabled();
    return this.feedingRepo.getSchedule(tankId);
  }

  async updateSchedule(tankId: string, schedule: FeedingSchedule): Promise<FeedingSchedule> {
    this.assertEnabled();
    const saved: FeedingSchedule = {
      ...schedule,
      updated_at: this.clock.nowIso(),
    };
    await this.feedingRepo.saveSchedule(tankId, saved);
    return saved;
  }

  async triggerScheduledFeedIfDue(tankId: string): Promise<FeedCommandRecord | null> {
    if (!this.enabled) {
      return null;
    }
    const schedule = await this.feedingRepo.getSchedule(tankId);
    if (!schedule || !schedule.enabled) {
      return null;
    }

    const { localDate, hhMm, isoWeekday } = formatHoChiMinhDateAndTime(this.clock.now());
    if (!schedule.days_of_week.includes(isoWeekday) || !schedule.times.includes(hhMm)) {
      return null;
    }

    const occurrenceKey = `${schedule.schedule_id}_${localDate}_${hhMm.replace(':', '-')}`;
    const idempotencyKey = `sched_${occurrenceKey}`;
    const pendingId = `feed-${crypto.randomUUID().slice(0, 12)}`;
    const claimToken = crypto.randomUUID();

    const claimed = await this.feedingRepo.claimScheduleOccurrence(
      tankId,
      occurrenceKey,
      pendingId,
      claimToken,
      this.clock.nowIso(),
    );
    if (!claimed) {
      return null; // Already claimed by another worker or earlier tick
    }

    try {
      const { command } = await this.createCommand(tankId, {
        idempotency_key: idempotencyKey,
        source: 'schedule',
      });
      return command;
    } catch (err) {
      // Release only if we still own the claimToken, so another worker's claim is never touched.
      await this.feedingRepo
        .releaseScheduleOccurrence(tankId, occurrenceKey, claimToken)
        .catch(() => undefined);
      throw err;
    }
  }

  async triggerAllDueSchedules(
    onTankError?: (tankId: string, err: unknown) => void,
  ): Promise<FeedCommandRecord[]> {
    if (!this.enabled) {
      return [];
    }
    const tankIds = await this.feedingRepo.listTanksWithSchedules();
    const created: FeedCommandRecord[] = [];
    for (const tankId of tankIds) {
      try {
        const cmd = await this.triggerScheduledFeedIfDue(tankId);
        if (cmd) {
          created.push(cmd);
        }
      } catch (err) {
        if (onTankError) {
          onTankError(tankId, err);
        }
      }
    }
    return created;
  }
}
