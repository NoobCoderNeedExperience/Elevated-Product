import { AlertCircle, AlertTriangle, CheckCircle2, Clock, WifiOff } from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import {
  assessSensor,
  deriveAquariumStatus,
  type SensorAssessment,
} from '@/lib/aquarium-status';
import { cn } from '@/lib/cn';
import {
  formatPh,
  formatRelativeTimeVi,
  formatTemperature,
  formatTimestampVi,
  getSensorTimestamp,
} from '@/lib/format';
import type { LatestSensorState, LatestTankResponse, ReferenceRanges } from '@/types/aquarium';
import { ReferenceRangeRuler } from './ReferenceRangeRuler';

function SensorStatusLine({ assessment }: { assessment: SensorAssessment }) {
  if (assessment.kind === 'ok') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-healthy)]">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{assessment.label}</span>
      </span>
    );
  }
  if (assessment.kind === 'stale') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-warning)]">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{assessment.label}</span>
      </span>
    );
  }
  if (assessment.kind === 'out_of_range' || assessment.kind === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-critical)]">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{assessment.label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{assessment.label}</span>
    </span>
  );
}

function TemperatureMeasurement({
  sensor,
  ranges,
}: {
  sensor: LatestSensorState;
  ranges: ReferenceRanges;
}) {
  const assessment = assessSensor(sensor, ranges.tempMin, ranges.tempMax, 'Nhiệt độ');
  const ts = getSensorTimestamp(sensor);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-[var(--text-secondary)]">Nhiệt độ nước</span>
        {ts.isEstimated && (
          <span className="text-[11px] text-[#B45309]">Thời gian ước lượng</span>
        )}
      </div>

      <div className="space-y-1.5">
        <div
          className={cn(
            'tracking-tight',
            assessment.hasValidValue
              ? cn(
                  'sensor-value text-[44px] sm:text-[52px]',
                  assessment.kind === 'out_of_range'
                    ? 'text-[var(--status-critical)]'
                    : assessment.kind === 'stale'
                      ? 'text-[var(--text-secondary)]'
                      : 'text-[var(--text-primary)]',
                )
              : 'font-heading text-xl sm:text-2xl font-semibold text-[var(--text-muted)] py-1.5',
          )}
        >
          {assessment.hasValidValue ? formatTemperature(sensor.value) : 'Không có dữ liệu hợp lệ'}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SensorStatusLine assessment={assessment} />
          {!assessment.hasValidValue && sensor.error_code && (
            <span className="font-measurement text-xs text-[var(--text-muted)]">
              ({sensor.error_code})
            </span>
          )}
        </div>
      </div>

      <ReferenceRangeRuler
        label="Thước đo nhiệt độ nước"
        value={assessment.hasValidValue ? sensor.value : null}
        domainMin={20}
        domainMax={32}
        refMin={ranges.tempMin}
        refMax={ranges.tempMax}
        unitLabel="°C"
        isStale={assessment.kind === 'stale'}
        isOutOfRange={assessment.kind === 'out_of_range'}
      />
    </div>
  );
}

function PHMeasurement({
  sensor,
  ranges,
}: {
  sensor: LatestSensorState;
  ranges: ReferenceRanges;
}) {
  const assessment = assessSensor(sensor, ranges.phMin, ranges.phMax, 'Độ pH');
  const ts = getSensorTimestamp(sensor);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-[var(--text-secondary)]">Độ pH nước</span>
        <div className="flex items-center gap-2">
          {ts.isEstimated && (
            <span className="text-[11px] text-[#B45309]">Thời gian ước lượng</span>
          )}
          {sensor.status === 'ok' && !sensor.calibration_id && (
            <span className="text-[11px] text-[#B45309]">Chưa có mã hiệu chuẩn</span>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div
          className={cn(
            'tracking-tight',
            assessment.hasValidValue
              ? cn(
                  'sensor-value text-[44px] sm:text-[52px]',
                  assessment.kind === 'out_of_range'
                    ? 'text-[var(--status-critical)]'
                    : assessment.kind === 'stale'
                      ? 'text-[var(--text-secondary)]'
                      : 'text-[var(--text-primary)]',
                )
              : 'font-heading text-xl sm:text-2xl font-semibold text-[var(--text-muted)] py-1.5',
          )}
        >
          {assessment.hasValidValue ? formatPh(sensor.value) : 'Không có dữ liệu hợp lệ'}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SensorStatusLine assessment={assessment} />
          {!assessment.hasValidValue && sensor.error_code && (
            <span className="font-measurement text-xs text-[var(--text-muted)]">
              ({sensor.error_code})
            </span>
          )}
        </div>
      </div>

      <ReferenceRangeRuler
        label="Thước đo độ pH nước"
        value={assessment.hasValidValue ? sensor.value : null}
        domainMin={5}
        domainMax={9}
        refMin={ranges.phMin}
        refMax={ranges.phMax}
        unitLabel="pH"
        isStale={assessment.kind === 'stale'}
        isOutOfRange={assessment.kind === 'out_of_range'}
      />
    </div>
  );
}

export interface WaterProfileProps {
  latest: LatestTankResponse | undefined;
  ranges: ReferenceRanges;
  deviceId?: string | null;
}

export function WaterProfile({ latest, ranges, deviceId }: WaterProfileProps) {
  const overall = deriveAquariumStatus(latest, ranges);

  const badgeTone =
    overall.kind === 'stable'
      ? 'healthy'
      : overall.kind === 'critical'
        ? 'critical'
        : overall.kind === 'offline'
          ? 'offline'
          : overall.kind === 'attention'
            ? 'warning'
            : 'neutral';

  const latestTs = latest
    ? getSensorTimestamp(latest.temperature).iso ?? getSensorTimestamp(latest.ph).iso
    : null;

  return (
    <section
      aria-label="Môi trường nước"
      className="relative overflow-hidden rounded-2xl border border-[var(--water-boundary)] bg-[var(--water-surface)]"
    >
      {/* Top surface header */}
      <div className="px-5 pt-5 pb-4 sm:px-7 sm:pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-lg font-semibold text-[var(--text-primary)]">
              Môi trường nước
            </h2>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{overall.summaryText}</p>
          </div>
          <StatusBadge tone={badgeTone} label={overall.badgeText} />
        </div>
      </div>

      {/* Subtle SVG water surface contour (static visual metaphor, not animated) */}
      <div className="w-full leading-none" aria-hidden="true">
        <svg
          viewBox="0 0 1200 28"
          preserveAspectRatio="none"
          className="block h-5 w-full"
        >
          <path
            d="M0,14 C180,26 360,2 540,14 C720,26 900,2 1080,14 C1140,18 1175,16 1200,14 L1200,28 L0,28 Z"
            fill="var(--water-body)"
          />
          <path
            d="M0,14 C180,26 360,2 540,14 C720,26 900,2 1080,14 C1140,18 1175,16 1200,14"
            fill="none"
            stroke="var(--water-boundary)"
            strokeWidth="2"
          />
        </svg>
      </div>

      {/* Water body containing dual independent measurements */}
      <div className="bg-[var(--water-body)] px-5 pt-3 pb-6 sm:px-7">
        {!latest || overall.kind === 'empty' ? (
          <div className="flex items-center gap-3 rounded-xl border border-[var(--water-boundary)] bg-white/60 px-4 py-6 text-sm text-[var(--text-secondary)]">
            <WifiOff className="h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <span>Chưa có dữ liệu cảm biến từ thiết bị. Hệ thống sẽ tự động cập nhật mỗi 15 giây.</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
            <div className="md:border-r md:border-[var(--water-boundary)] md:pr-8">
              <TemperatureMeasurement sensor={latest.temperature} ranges={ranges} />
            </div>
            <div>
              <PHMeasurement sensor={latest.ph} ranges={ranges} />
            </div>
          </div>
        )}
      </div>

      {/* Footer metadata */}
      <div className="flex flex-col gap-1 border-t border-[var(--water-boundary)] bg-white/75 px-5 py-3 text-xs text-[var(--text-secondary)] sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-measurement font-medium text-[var(--text-primary)]">
            {deviceId || 'dev-01'}
          </span>
          <span aria-hidden="true">/</span>
          <span>
            {latestTs
              ? `Cập nhật ${formatRelativeTimeVi(latestTs)} (${formatTimestampVi(latestTs)})`
              : 'Chưa có mốc thời gian cập nhật'}
          </span>
        </div>
        <span className="text-[var(--text-muted)]">
          Ngưỡng tham chiếu tạm thời (cần xác nhận theo loài cá)
        </span>
      </div>
    </section>
  );
}
