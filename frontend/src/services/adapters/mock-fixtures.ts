import type {
  AlertRecord,
  FeedCommandRecord,
  FeedCommandStatus,
  FeedingSchedule,
  LatestTankResponse,
  MockScenarioId,
  ReadingItem,
} from '@/types/aquarium';

export interface MockScenarioOption {
  id: MockScenarioId;
  label: string;
  group: 'telemetry' | 'feeding' | 'auth';
}

export const MOCK_SCENARIO_OPTIONS: MockScenarioOption[] = [
  { id: 'normal', label: 'Bình thường (Nước ổn định)', group: 'telemetry' },
  { id: 'high_temp', label: 'Nhiệt độ cao (30.4 °C)', group: 'telemetry' },
  { id: 'low_temp', label: 'Nhiệt độ thấp (21.5 °C)', group: 'telemetry' },
  { id: 'out_of_range_ph', label: 'Độ pH ngoài ngưỡng (8.25 pH)', group: 'telemetry' },
  { id: 'ph_read_timeout', label: 'Lỗi cảm biến pH (READ_TIMEOUT)', group: 'telemetry' },
  { id: 'missing_sensor', label: 'Thiếu cảm biến pH (missing)', group: 'telemetry' },
  { id: 'stale_data', label: 'Dữ liệu cũ (>30 giây)', group: 'telemetry' },
  { id: 'device_offline', label: 'ESP32 ngoại tuyến (>45 giây)', group: 'telemetry' },
  { id: 'empty_db', label: 'Cơ sở dữ liệu trống (chưa có mẫu)', group: 'telemetry' },
  { id: 'unverified_timestamp', label: 'Đồng hồ ESP32 chưa đồng bộ', group: 'telemetry' },
  { id: 'feed_completed', label: 'Cho ăn: Hoàn tất chu trình servo', group: 'feeding' },
  { id: 'feed_blocked', label: 'Cho ăn: Bị chặn (feed_cooldown)', group: 'feeding' },
  { id: 'feed_failed', label: 'Cho ăn: Thất bại (reset_during_feed)', group: 'feeding' },
  { id: 'feed_expired', label: 'Cho ăn: Hết hạn (expired)', group: 'feeding' },
  { id: 'feed_duplicate', label: 'Cho ăn: Trùng lặp (duplicate)', group: 'feeding' },
  { id: 'ambiguous_network', label: 'Cho ăn: Lỗi mạng không rõ kết quả', group: 'feeding' },
  { id: 'unauthorized', label: 'Không có quyền truy cập bể (403)', group: 'auth' },
];

export function buildMockLatest(
  tankId: string,
  scenario: MockScenarioId,
  nowMs: number = Date.now(),
): LatestTankResponse {
  const recentIso = new Date(nowMs - 10_000).toISOString();
  const staleIso = new Date(nowMs - 95_000).toISOString();

  const baseOk: LatestTankResponse = {
    tank_id: tankId,
    device_online: true,
    temperature: {
      value: 26.2,
      unit: 'degC',
      status: 'ok',
      error_code: null,
      is_stale: false,
      measured_at: recentIso,
      received_at: recentIso,
      time_unverified: false,
    },
    ph: {
      value: 7.15,
      unit: 'pH',
      status: 'ok',
      error_code: null,
      is_stale: false,
      measured_at: recentIso,
      received_at: recentIso,
      time_unverified: false,
      calibration_id: 'ph-cal-01',
    },
  };

  switch (scenario) {
    case 'high_temp':
      return {
        ...baseOk,
        temperature: { ...baseOk.temperature, value: 30.4 },
      };
    case 'low_temp':
      return {
        ...baseOk,
        temperature: { ...baseOk.temperature, value: 21.5 },
      };
    case 'out_of_range_ph':
      return {
        ...baseOk,
        ph: { ...baseOk.ph, value: 8.25 },
      };
    case 'ph_read_timeout':
      return {
        ...baseOk,
        ph: {
          value: null,
          unit: 'pH',
          status: 'error',
          error_code: 'READ_TIMEOUT',
          is_stale: true,
          measured_at: null,
          received_at: recentIso,
          time_unverified: true,
          calibration_id: 'ph-cal-01',
        },
      };
    case 'missing_sensor':
      return {
        ...baseOk,
        ph: {
          value: null,
          unit: 'pH',
          status: 'missing',
          error_code: 'SENSOR_NOT_CONFIGURED',
          is_stale: true,
          measured_at: null,
          received_at: null,
          time_unverified: true,
          calibration_id: null,
        },
      };
    case 'stale_data':
      return {
        tank_id: tankId,
        device_online: true,
        temperature: {
          ...baseOk.temperature,
          is_stale: true,
          measured_at: staleIso,
          received_at: staleIso,
        },
        ph: {
          ...baseOk.ph,
          is_stale: true,
          measured_at: staleIso,
          received_at: staleIso,
        },
      };
    case 'device_offline':
      return {
        tank_id: tankId,
        device_online: false,
        temperature: {
          ...baseOk.temperature,
          is_stale: true,
          measured_at: staleIso,
          received_at: staleIso,
        },
        ph: {
          ...baseOk.ph,
          is_stale: true,
          measured_at: staleIso,
          received_at: staleIso,
        },
      };
    case 'empty_db':
      return {
        tank_id: tankId,
        device_online: false,
        temperature: {
          value: null,
          unit: 'degC',
          status: 'missing',
          error_code: null,
          is_stale: true,
          measured_at: null,
          received_at: null,
          time_unverified: true,
        },
        ph: {
          value: null,
          unit: 'pH',
          status: 'missing',
          error_code: null,
          is_stale: true,
          measured_at: null,
          received_at: null,
          time_unverified: true,
          calibration_id: null,
        },
      };
    case 'unverified_timestamp':
      return {
        ...baseOk,
        temperature: {
          ...baseOk.temperature,
          measured_at: null,
          time_unverified: true,
        },
        ph: {
          ...baseOk.ph,
          measured_at: null,
          time_unverified: true,
        },
      };
    default:
      return baseOk;
  }
}

export function buildMockReadings(
  scenario: MockScenarioId,
  nowMs: number = Date.now(),
  count = 48,
): ReadingItem[] {
  if (scenario === 'empty_db') return [];

  const items: ReadingItem[] = [];
  const stepMs = 5 * 60 * 1000;

  for (let i = 0; i < count; i++) {
    const ts = new Date(nowMs - (count - 1 - i) * stepMs).toISOString();
    const wave = Math.sin(i / 4);
    let tempVal: number | null = Number((26.1 + wave * 0.4).toFixed(2));
    const tempStatus: 'ok' | 'error' | 'missing' = 'ok';
    const tempErr: string | null = null;

    let phVal: number | null = Number((7.12 + Math.cos(i / 5) * 0.12).toFixed(2));
    let phStatus: 'ok' | 'error' | 'missing' = 'ok';
    let phErr: string | null = null;
    const flags: ReadingItem['quality_flags'] = [];

    // Deterministic gap in middle of chart to demonstrate connectNulls={false}
    if (i === 18 || i === 19) {
      phVal = null;
      phStatus = 'error';
      phErr = 'READ_TIMEOUT';
      flags.push('invalid');
    }

    if (scenario === 'high_temp' && i >= count - 6) {
      tempVal = Number((29.5 + (i - (count - 6)) * 0.2).toFixed(1));
    } else if (scenario === 'low_temp' && i >= count - 6) {
      tempVal = Number((22.2 - (i - (count - 6)) * 0.15).toFixed(1));
    } else if (scenario === 'out_of_range_ph' && i >= count - 6) {
      phVal = 8.25;
    } else if (scenario === 'ph_read_timeout' && i >= count - 4) {
      phVal = null;
      phStatus = 'error';
      phErr = 'READ_TIMEOUT';
      flags.push('invalid');
    } else if (scenario === 'missing_sensor') {
      phVal = null;
      phStatus = 'missing';
      phErr = 'SENSOR_NOT_CONFIGURED';
      flags.push('missing');
    } else if (scenario === 'unverified_timestamp') {
      flags.push('time_unverified');
    }

    items.push({
      device_id: 'dev-01',
      message_id: `dev-01-${1000 + i}`,
      measured_at: scenario === 'unverified_timestamp' ? null : ts,
      received_at: ts,
      uptime_ms: (1000 + i) * 15000,
      temperature: {
        value: tempVal,
        unit: 'degC',
        status: tempStatus,
        error_code: tempErr,
      },
      ph: {
        value: phVal,
        unit: 'pH',
        status: phStatus,
        error_code: phErr,
        calibration_id: scenario === 'missing_sensor' ? null : 'ph-cal-01',
      },
      quality_flags: flags,
    });
  }

  return items;
}

export function buildMockFeedCommands(
  tankId: string,
  nowMs: number = Date.now(),
): FeedCommandRecord[] {
  const mkIso = (offsetMin: number) => new Date(nowMs - offsetMin * 60_000).toISOString();
  return [
    {
      schema_version: 1,
      command_id: 'feed-00041',
      device_id: 'dev-01',
      tank_id: tankId,
      type: 'feed_once',
      source: 'schedule',
      idempotency_key: 'sched-01-2026-12-04-08:00',
      status: 'completed',
      reason: null,
      created_at: mkIso(180),
      expires_at: mkIso(179),
      reported_at: mkIso(180),
      received_at: mkIso(180),
    },
    {
      schema_version: 1,
      command_id: 'feed-00040',
      device_id: 'dev-01',
      tank_id: tankId,
      type: 'feed_once',
      source: 'manual',
      idempotency_key: 'click-8a10',
      status: 'blocked',
      reason: 'feed_cooldown',
      created_at: mkIso(420),
      expires_at: mkIso(419),
      reported_at: mkIso(420),
      received_at: mkIso(420),
    },
  ];
}

export function buildMockSchedule(): FeedingSchedule {
  return {
    schedule_id: 'sched-01',
    enabled: true,
    timezone: 'Asia/Ho_Chi_Minh',
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    times: ['08:00', '18:00'],
    updated_at: '2026-12-04T01:00:00Z',
  };
}

export function buildMockAlerts(tankId: string, scenario: MockScenarioId): AlertRecord[] {
  if (scenario === 'ph_read_timeout') {
    return [
      {
        alert_id: 'alert-ph-timeout-01',
        tank_id: tankId,
        device_id: 'dev-01',
        type: 'sensor_read_timeout',
        resource: 'ph',
        severity: 'warning',
        status: 'active',
        created_at: new Date(Date.now() - 120_000).toISOString(),
        updated_at: new Date(Date.now() - 15_000).toISOString(),
        resolved_at: null,
        message: 'Cảm biến pH quá thời gian đọc (READ_TIMEOUT)',
      },
    ];
  }
  return [];
}

export function getTargetTerminalStatusForScenario(scenario: MockScenarioId): {
  status: Exclude<FeedCommandStatus, 'pending' | 'accepted'>;
  reason: string | null;
} {
  switch (scenario) {
    case 'feed_blocked':
      return { status: 'blocked', reason: 'feed_cooldown' };
    case 'feed_failed':
      return { status: 'failed', reason: 'reset_during_feed' };
    case 'feed_expired':
      return { status: 'expired', reason: null };
    case 'feed_duplicate':
      return { status: 'duplicate', reason: null };
    default:
      return { status: 'completed', reason: null };
  }
}
