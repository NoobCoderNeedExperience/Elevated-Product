import type { LatestSensorState } from '@/types/aquarium';

export const AQUARIUM_TIMEZONE = 'Asia/Ho_Chi_Minh';

export function formatTemperature(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toFixed(1)} °C`;
}

export function formatPh(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toFixed(2)} pH`;
}

export function formatTimestampVi(iso: string | null | undefined): string {
  if (!iso) return 'Chưa có mốc thời gian';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Thời gian không hợp lệ';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: AQUARIUM_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ms));
}

export function formatShortTimeVi(iso: string | null | undefined): string {
  if (!iso) return '--:--';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '--:--';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: AQUARIUM_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ms));
}

export function formatRelativeTimeVi(
  iso: string | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (!iso) return 'Chưa có dữ liệu';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Không rõ thời gian';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 5) return 'Vừa xong';
  if (diffSec < 60) return `${diffSec} giây trước`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} ngày trước`;
}

export function getSensorTimestamp(sensor: LatestSensorState): {
  iso: string | null;
  isEstimated: boolean;
} {
  if (sensor.measured_at && !sensor.time_unverified) {
    return { iso: sensor.measured_at, isEstimated: false };
  }
  if (sensor.received_at) {
    return { iso: sensor.received_at, isEstimated: true };
  }
  return { iso: null, isEstimated: false };
}
