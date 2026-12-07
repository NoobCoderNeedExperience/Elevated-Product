import type { LatestSensorState, LatestTankResponse, ReferenceRanges } from '@/types/aquarium';

export const DEFAULT_REFERENCE_RANGES: ReferenceRanges = {
  tempMin: 24,
  tempMax: 28,
  phMin: 6.5,
  phMax: 7.5,
};

export type SensorHealthKind =
  | 'ok'
  | 'out_of_range'
  | 'stale'
  | 'error'
  | 'missing';

export interface SensorAssessment {
  kind: SensorHealthKind;
  label: string;
  detail: string;
  hasValidValue: boolean;
  isWithinRange: boolean | null;
}

export function assessSensor(
  sensor: LatestSensorState,
  min: number,
  max: number,
  sensorName: string,
): SensorAssessment {
  if (sensor.status === 'missing') {
    return {
      kind: 'missing',
      label: 'Chưa lắp đặt',
      detail: `Không có dữ liệu hợp lệ (${sensor.error_code ?? 'SENSOR_NOT_CONFIGURED'})`,
      hasValidValue: false,
      isWithinRange: null,
    };
  }

  if (sensor.status === 'error' || sensor.value === null) {
    return {
      kind: 'error',
      label: 'Lỗi cảm biến',
      detail: `Không có dữ liệu hợp lệ (${sensor.error_code ?? 'READ_ERROR'})`,
      hasValidValue: false,
      isWithinRange: null,
    };
  }

  const inRange = sensor.value >= min && sensor.value <= max;

  if (sensor.is_stale) {
    return {
      kind: 'stale',
      label: 'Dữ liệu cũ',
      detail: `${sensorName} chưa có mẫu mới trong hơn 30 giây`,
      hasValidValue: true,
      isWithinRange: inRange,
    };
  }

  if (!inRange) {
    return {
      kind: 'out_of_range',
      label: sensor.value > max ? 'Cao hơn ngưỡng' : 'Thấp hơn ngưỡng',
      detail: `${sensorName} nằm ngoài khoảng tham chiếu ${min}–${max}`,
      hasValidValue: true,
      isWithinRange: false,
    };
  }

  return {
    kind: 'ok',
    label: 'Bình thường',
    detail: 'Trong ngưỡng tham chiếu',
    hasValidValue: true,
    isWithinRange: true,
  };
}

export type AquariumOverallKind =
  | 'stable'
  | 'attention'
  | 'critical'
  | 'offline'
  | 'empty';

export interface AquariumOverallStatus {
  kind: AquariumOverallKind;
  badgeText: string;
  summaryText: string;
}

export function deriveAquariumStatus(
  latest: LatestTankResponse | undefined,
  ranges: ReferenceRanges,
): AquariumOverallStatus {
  if (!latest) {
    return {
      kind: 'empty',
      badgeText: 'Chưa có dữ liệu',
      summaryText: 'Chưa có dữ liệu cảm biến từ thiết bị.',
    };
  }

  const temp = assessSensor(latest.temperature, ranges.tempMin, ranges.tempMax, 'Nhiệt độ');
  const ph = assessSensor(latest.ph, ranges.phMin, ranges.phMax, 'Độ pH');

  if (
    !latest.device_online &&
    temp.kind === 'missing' &&
    ph.kind === 'missing' &&
    !latest.temperature.received_at &&
    !latest.ph.received_at
  ) {
    return {
      kind: 'empty',
      badgeText: 'Chưa có dữ liệu',
      summaryText: 'Chưa có dữ liệu cảm biến từ thiết bị.',
    };
  }

  if (!latest.device_online) {
    return {
      kind: 'offline',
      badgeText: 'ESP32 ngoại tuyến',
      summaryText: 'Thiết bị mất kết nối quá 45 giây. Đã khóa cho ăn thủ công.',
    };
  }

  if (temp.kind === 'out_of_range' || ph.kind === 'out_of_range') {
    return {
      kind: 'critical',
      badgeText: 'Ngoài ngưỡng',
      summaryText: 'Có chỉ số môi trường nằm ngoài khoảng tham chiếu.',
    };
  }

  if (
    temp.kind === 'error' ||
    temp.kind === 'missing' ||
    temp.kind === 'stale' ||
    ph.kind === 'error' ||
    ph.kind === 'missing' ||
    ph.kind === 'stale'
  ) {
    return {
      kind: 'attention',
      badgeText: 'Cần kiểm tra',
      summaryText: 'Một hoặc nhiều cảm biến có dữ liệu cũ, lỗi hoặc chưa sẵn sàng.',
    };
  }

  if (latest.temperature.time_unverified || latest.ph.time_unverified) {
    return {
      kind: 'attention',
      badgeText: 'Giờ chưa đồng bộ',
      summaryText: 'Các chỉ số trong ngưỡng nhưng đồng hồ thiết bị chưa đồng bộ.',
    };
  }

  return {
    kind: 'stable',
    badgeText: 'Trong ngưỡng',
    summaryText: 'Nước ổn định',
  };
}

export interface RulerPosition {
  percent: number;
  clampedLow: boolean;
  clampedHigh: boolean;
  rangeStartPercent: number;
  rangeWidthPercent: number;
}

export function computeRulerPosition(
  value: number | null,
  domainMin: number,
  domainMax: number,
  refMin: number,
  refMax: number,
): RulerPosition | null {
  const span = domainMax - domainMin;
  if (span <= 0) return null;

  const clamp01 = (n: number) => Math.max(0, Math.min(100, n));
  const rangeStartPercent = clamp01(((refMin - domainMin) / span) * 100);
  const rangeEndPercent = clamp01(((refMax - domainMin) / span) * 100);
  const rangeWidthPercent = Math.max(0, rangeEndPercent - rangeStartPercent);

  if (value === null || !Number.isFinite(value)) {
    return {
      percent: 0,
      clampedLow: false,
      clampedHigh: false,
      rangeStartPercent,
      rangeWidthPercent,
    };
  }

  const rawPercent = ((value - domainMin) / span) * 100;
  return {
    percent: clamp01(rawPercent),
    clampedLow: value < domainMin,
    clampedHigh: value > domainMax,
    rangeStartPercent,
    rangeWidthPercent,
  };
}

export interface DerivedTelemetryWarning {
  id: string;
  severity: 'warning' | 'critical';
  title: string;
  description: string;
  nextStep: string;
}

export function deriveTelemetryWarnings(
  latest: LatestTankResponse | undefined,
  ranges: ReferenceRanges,
): DerivedTelemetryWarning[] {
  if (!latest) return [];
  const warnings: DerivedTelemetryWarning[] = [];

  if (!latest.device_online) {
    warnings.push({
      id: 'device-offline',
      severity: 'critical',
      title: 'ESP32 ngoại tuyến',
      description: 'Backend không nhận được bản tin telemetry từ thiết bị trong 45 giây gần nhất.',
      nextStep: 'Kiểm tra nguồn điện, kết nối Wi-Fi của ESP32 và thử làm mới sau 15 giây.',
    });
  }

  const temp = assessSensor(latest.temperature, ranges.tempMin, ranges.tempMax, 'Nhiệt độ');
  if (temp.kind === 'error') {
    warnings.push({
      id: 'temp-error',
      severity: 'critical',
      title: 'Cảm biến nhiệt độ gặp lỗi',
      description: temp.detail,
      nextStep: 'Kiểm tra dây nối đầu dò nhiệt độ trên ESP32; lệnh cho ăn sẽ bị chặn khi thiếu nhiệt độ hợp lệ.',
    });
  } else if (temp.kind === 'missing') {
    warnings.push({
      id: 'temp-missing',
      severity: 'warning',
      title: 'Chưa có cảm biến nhiệt độ',
      description: temp.detail,
      nextStep: 'Kiểm tra cấu hình chân cảm biến nhiệt độ trên thiết bị.',
    });
  } else if (temp.kind === 'stale') {
    warnings.push({
      id: 'temp-stale',
      severity: 'warning',
      title: 'Dữ liệu nhiệt độ đã cũ',
      description: 'Quá 30 giây chưa nhận được mẫu nhiệt độ hợp lệ mới.',
      nextStep: 'Theo dõi bản tin kế tiếp; không coi số đo cũ là tình trạng hiện tại.',
    });
  } else if (temp.kind === 'out_of_range') {
    warnings.push({
      id: 'temp-out-of-range',
      severity: 'critical',
      title: 'Nhiệt độ ngoài ngưỡng tham chiếu',
      description: `Nhiệt độ hiện tại (${latest.temperature.value?.toFixed(1)} °C) nằm ngoài khoảng ${ranges.tempMin}–${ranges.tempMax} °C.`,
      nextStep: 'Kiểm tra máy sưởi hoặc quạt làm mát bể cá. ESP32 có thể từ chối lệnh cho ăn ngoài 24–28 °C.',
    });
  }

  const ph = assessSensor(latest.ph, ranges.phMin, ranges.phMax, 'Độ pH');
  if (ph.kind === 'error') {
    warnings.push({
      id: 'ph-error',
      severity: 'warning',
      title: 'Cảm biến pH không phản hồi',
      description: ph.detail,
      nextStep: 'Kiểm tra đầu dò pH và mạch chuyển đổi ADC; số đo nhiệt độ vẫn hoạt động độc lập.',
    });
  } else if (ph.kind === 'missing') {
    warnings.push({
      id: 'ph-missing',
      severity: 'warning',
      title: 'Chưa có cảm biến pH',
      description: ph.detail,
      nextStep: 'Kiểm tra cấu hình cảm biến pH trên ESP32.',
    });
  } else if (ph.kind === 'stale') {
    warnings.push({
      id: 'ph-stale',
      severity: 'warning',
      title: 'Dữ liệu pH đã cũ',
      description: 'Quá 30 giây chưa nhận được mẫu pH hợp lệ mới.',
      nextStep: 'Đang chờ mẫu đo pH mới từ thiết bị.',
    });
  } else if (ph.kind === 'out_of_range') {
    warnings.push({
      id: 'ph-out-of-range',
      severity: 'critical',
      title: 'Độ pH ngoài ngưỡng tham chiếu',
      description: `Độ pH hiện tại (${latest.ph.value?.toFixed(2)}) nằm ngoài khoảng ${ranges.phMin}–${ranges.phMax}.`,
      nextStep: 'Kiểm tra chất lượng nước và thay nước một phần nếu cần.',
    });
  }

  if (latest.temperature.time_unverified || latest.ph.time_unverified) {
    warnings.push({
      id: 'time-unverified',
      severity: 'warning',
      title: 'Thời gian thiết bị chưa đồng bộ',
      description: 'ESP32 chưa đồng bộ NTP/RTC nên mốc thời gian hiển thị là thời điểm backend nhận được (ước lượng).',
      nextStep: 'Kiểm tra kết nối NTP của ESP32 để có mốc thời gian đo chính xác.',
    });
  }

  if (latest.ph.status === 'ok' && !latest.ph.calibration_id) {
    warnings.push({
      id: 'ph-uncalibrated-info',
      severity: 'warning',
      title: 'Thiếu thông tin hiệu chuẩn pH',
      description: 'Mẫu pH hiện tại không kèm mã hiệu chuẩn (calibration_id).',
      nextStep: 'Thực hiện hiệu chuẩn pH chuẩn để đảm bảo độ chính xác ±0.1 pH.',
    });
  }

  return warnings;
}
