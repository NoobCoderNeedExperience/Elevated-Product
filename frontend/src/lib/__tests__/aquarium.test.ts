import { describe, expect, it } from 'vitest';
import {
  assessSensor,
  computeRulerPosition,
  DEFAULT_REFERENCE_RANGES,
  deriveAquariumStatus,
} from '@/lib/aquarium-status';
import { resolveAppMode } from '@/lib/env';
import { formatPh, formatTemperature, formatTimestampVi } from '@/lib/format';
import { computeMonitoringStatistics } from '@/lib/monitoring-stats';
import {
  computeNextScheduledRun,
  normalizeDaysOfWeek,
  normalizeTimes,
  validateScheduleInput,
} from '@/lib/schedule';
import type { LatestTankResponse, ReadingItem } from '@/types/aquarium';

describe('format utilities', () => {
  it('formats temperature and pH accurately and never replaces null with 0', () => {
    expect(formatTemperature(26.2)).toBe('26.2 °C');
    expect(formatTemperature(null)).toBe('—');
    expect(formatTemperature(undefined)).toBe('—');
    expect(formatPh(7.15)).toBe('7.15 pH');
    expect(formatPh(null)).toBe('—');
    expect(formatPh(0)).toBe('0.00 pH');
  });

  it('formats timestamps in Asia/Ho_Chi_Minh', () => {
    expect(formatTimestampVi(null)).toBe('Chưa có mốc thời gian');
    const formatted = formatTimestampVi('2026-12-03T07:00:00Z');
    expect(formatted).toContain('14:00:00');
  });
});

describe('aquarium status and ruler', () => {
  const baseLatest: LatestTankResponse = {
    tank_id: 'tank-01',
    device_online: true,
    temperature: {
      value: 26.2,
      unit: 'degC',
      status: 'ok',
      error_code: null,
      is_stale: false,
      measured_at: '2026-12-03T07:00:00Z',
      received_at: '2026-12-03T07:00:01Z',
      time_unverified: false,
    },
    ph: {
      value: 7.15,
      unit: 'pH',
      status: 'ok',
      error_code: null,
      is_stale: false,
      measured_at: '2026-12-03T07:00:00Z',
      received_at: '2026-12-03T07:00:01Z',
      time_unverified: false,
      calibration_id: 'ph-cal-01',
    },
  };

  it('derives stable only when online, fresh, valid, and within range', () => {
    expect(deriveAquariumStatus(baseLatest, DEFAULT_REFERENCE_RANGES).kind).toBe('stable');
  });

  it('never labels aquarium stable when offline, stale, error, or out of range', () => {
    expect(
      deriveAquariumStatus({ ...baseLatest, device_online: false }, DEFAULT_REFERENCE_RANGES).kind,
    ).toBe('offline');

    expect(
      deriveAquariumStatus(
        {
          ...baseLatest,
          temperature: { ...baseLatest.temperature, is_stale: true },
        },
        DEFAULT_REFERENCE_RANGES,
      ).kind,
    ).toBe('attention');

    expect(
      deriveAquariumStatus(
        {
          ...baseLatest,
          ph: { ...baseLatest.ph, status: 'error', value: null, error_code: 'READ_TIMEOUT' },
        },
        DEFAULT_REFERENCE_RANGES,
      ).kind,
    ).toBe('attention');

    expect(
      deriveAquariumStatus(
        {
          ...baseLatest,
          temperature: { ...baseLatest.temperature, value: 30.5 },
        },
        DEFAULT_REFERENCE_RANGES,
      ).kind,
    ).toBe('critical');
  });

  it('assesses sensors independently', () => {
    const temp = assessSensor(baseLatest.temperature, 24, 28, 'Nhiệt độ');
    expect(temp.kind).toBe('ok');
    expect(temp.hasValidValue).toBe(true);
  });

  it('computes proportional ruler positions and clamps out-of-domain values', () => {
    const mid = computeRulerPosition(26, 20, 32, 24, 28);
    expect(mid?.percent).toBeCloseTo(50, 1);
    expect(mid?.clampedLow).toBe(false);
    expect(mid?.clampedHigh).toBe(false);

    const low = computeRulerPosition(15, 20, 32, 24, 28);
    expect(low?.percent).toBe(0);
    expect(low?.clampedLow).toBe(true);

    const high = computeRulerPosition(35, 20, 32, 24, 28);
    expect(high?.percent).toBe(100);
    expect(high?.clampedHigh).toBe(true);
  });
});

describe('Contract 4 monitoring statistics', () => {
  it('excludes invalid, missing, stale, and uncalibrated samples from valid stats', () => {
    const items: ReadingItem[] = [
      {
        device_id: 'dev-01',
        message_id: 'm1',
        measured_at: '2026-12-03T07:00:00Z',
        received_at: '2026-12-03T07:00:01Z',
        temperature: { value: 25.0, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: 7.0, unit: 'pH', status: 'ok', error_code: null },
        quality_flags: [],
      },
      {
        device_id: 'dev-01',
        message_id: 'm2',
        measured_at: '2026-12-03T07:01:00Z',
        received_at: '2026-12-03T07:01:01Z',
        temperature: { value: 27.0, unit: 'degC', status: 'ok', error_code: null },
        ph: { value: 8.5, unit: 'pH', status: 'ok', error_code: null },
        quality_flags: ['uncalibrated'],
      },
      {
        device_id: 'dev-01',
        message_id: 'm3',
        measured_at: '2026-12-03T07:02:00Z',
        received_at: '2026-12-03T07:02:01Z',
        temperature: { value: null, unit: 'degC', status: 'error', error_code: 'READ_TIMEOUT' },
        ph: { value: null, unit: 'pH', status: 'missing', error_code: 'SENSOR_NOT_CONFIGURED' },
        quality_flags: ['invalid', 'missing'],
      },
    ];

    const stats = computeMonitoringStatistics(items);
    expect(stats.temperature.validCount).toBe(2);
    expect(stats.temperature.errorCount).toBe(1);
    expect(stats.temperature.avg).toBeCloseTo(26.0, 2);
    expect(stats.ph.validCount).toBe(1);
    expect(stats.ph.missingCount).toBe(1);
    expect(stats.ph.excludedQualityCount).toBe(1);
    expect(stats.ph.avg).toBeCloseTo(7.0, 2);
  });
});

describe('schedule validation and next occurrence', () => {
  it('sorts and deduplicates days and times', () => {
    expect(normalizeDaysOfWeek([7, 1, 3, 1])).toEqual([1, 3, 7]);
    expect(normalizeTimes(['18:00', '08:00', '18:00', 'bad'])).toEqual(['08:00', '18:00']);
  });

  it('validates schedule constraints', () => {
    expect(validateScheduleInput({ enabled: true, days_of_week: [], times: ['08:00'] }).valid).toBe(
      false,
    );
    expect(
      validateScheduleInput({ enabled: true, days_of_week: [1, 2], times: ['08:00'] }).valid,
    ).toBe(true);
  });

  it('picks the next upcoming time rather than always the first item', () => {
    // 2026-12-04T04:00:00Z = 11:00 Asia/Ho_Chi_Minh (Friday, isoWeekday 5)
    const nowMs = Date.parse('2026-12-04T04:00:00Z');
    const next = computeNextScheduledRun(
      { enabled: true, days_of_week: [5, 6], times: ['08:00', '18:00'] },
      nowMs,
    );
    expect(next?.hhMm).toBe('18:00');
    expect(next?.daysOffset).toBe(0);
  });
});

describe('environment isolation', () => {
  it('forces live mode in production builds', () => {
    expect(resolveAppMode('mock', true)).toBe('live');
    expect(resolveAppMode('emulator', true)).toBe('live');
    expect(resolveAppMode('mock', false)).toBe('mock');
  });
});
