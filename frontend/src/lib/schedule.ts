import type { FeedingSchedule } from '@/types/aquarium';
import { AQUARIUM_TIMEZONE } from './format';

const HH_MM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizeDaysOfWeek(days: number[]): number[] {
  return Array.from(new Set(days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))).sort(
    (a, b) => a - b,
  );
}

export function normalizeTimes(times: string[]): string[] {
  return Array.from(new Set(times.map((t) => t.trim()).filter((t) => HH_MM_REGEX.test(t)))).sort();
}

export interface ScheduleValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateScheduleInput(schedule: {
  enabled: boolean;
  days_of_week: number[];
  times: string[];
}): ScheduleValidationResult {
  const errors: string[] = [];
  if (schedule.days_of_week.length === 0) {
    errors.push('Chọn ít nhất một ngày trong tuần.');
  }
  if (schedule.days_of_week.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
    errors.push('Ngày trong tuần phải nằm trong khoảng 1 (Thứ Hai) đến 7 (Chủ Nhật).');
  }
  if (schedule.times.length === 0) {
    errors.push('Thêm ít nhất một khung giờ cho ăn.');
  }
  if (schedule.times.length > 24) {
    errors.push('Tối đa 24 khung giờ cho ăn mỗi ngày.');
  }
  const invalidTime = schedule.times.find((t) => !HH_MM_REGEX.test(t));
  if (invalidTime) {
    errors.push(`Giờ "${invalidTime}" không đúng định dạng HH:mm (00:00–23:59).`);
  }
  return { valid: errors.length === 0, errors };
}

function getHoChiMinhParts(ms: number): {
  year: number;
  month: number;
  day: number;
  isoWeekday: number;
  hhMm: string;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: AQUARIUM_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    isoWeekday: weekdayMap[get('weekday')] ?? 1,
    hhMm: `${get('hour')}:${get('minute')}`,
  };
}

export interface NextScheduledRun {
  label: string;
  hhMm: string;
  daysOffset: number;
  isoWeekday: number;
}

export const WEEKDAY_LABELS_VI: Record<number, string> = {
  1: 'Thứ 2',
  2: 'Thứ 3',
  3: 'Thứ 4',
  4: 'Thứ 5',
  5: 'Thứ 6',
  6: 'Thứ 7',
  7: 'Chủ nhật',
};

/**
 * Computes the next scheduled feeding occurrence in Asia/Ho_Chi_Minh,
 * considering enabled state, sorted/deduplicated times, and selected weekdays.
 */
export function computeNextScheduledRun(
  schedule: Pick<FeedingSchedule, 'enabled' | 'days_of_week' | 'times'> | undefined,
  nowMs: number = Date.now(),
): NextScheduledRun | null {
  if (!schedule || !schedule.enabled) return null;
  const days = normalizeDaysOfWeek(schedule.days_of_week);
  const times = normalizeTimes(schedule.times);
  if (days.length === 0 || times.length === 0) return null;

  const nowParts = getHoChiMinhParts(nowMs);
  const dayMs = 24 * 60 * 60 * 1000;

  for (let offset = 0; offset <= 7; offset++) {
    const candidateParts = getHoChiMinhParts(nowMs + offset * dayMs);
    if (!days.includes(candidateParts.isoWeekday)) continue;

    for (const time of times) {
      if (offset === 0 && time <= nowParts.hhMm) {
        continue;
      }
      const dayLabel =
        offset === 0
          ? 'Hôm nay'
          : offset === 1
            ? 'Ngày mai'
            : WEEKDAY_LABELS_VI[candidateParts.isoWeekday];
      return {
        label: `${time} (${dayLabel})`,
        hhMm: time,
        daysOffset: offset,
        isoWeekday: candidateParts.isoWeekday,
      };
    }
  }

  return null;
}
