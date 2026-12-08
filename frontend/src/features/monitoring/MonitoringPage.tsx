import * as React from 'react';
import { useSelectedTank } from '@/app/providers/selected-tank-context';
import { ErrorState, LoadingBlock } from '@/components/feedback/StateViews';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useTankReadings } from '@/hooks/useAquariumQueries';
import { formatPh, formatTemperature } from '@/lib/format';
import { computeMonitoringStatistics } from '@/lib/monitoring-stats';
import {
  HistoricalSensorChart,
  TimeRangeSelector,
  type TimeRangeKey,
} from './HistoricalSensorChart';

function getRangeBounds(range: TimeRangeKey): { from: string; to: string } {
  const now = Date.now();
  const hours = range === '1h' ? 1 : range === '24h' ? 24 : 24 * 7;
  return {
    from: new Date(now - hours * 60 * 60 * 1000).toISOString(),
    to: new Date(now).toISOString(),
  };
}

export function MonitoringPage() {
  const { selectedTankId, referenceRanges } = useSelectedTank();
  const [timeRange, setTimeRange] = React.useState<TimeRangeKey>('24h');
  const [cursor, setCursor] = React.useState<string | undefined>(undefined);

  const bounds = React.useMemo(() => getRangeBounds(timeRange), [timeRange]);

  const readingsQuery = useTankReadings(selectedTankId, {
    from: bounds.from,
    to: bounds.to,
    limit: 200,
    cursor,
  });

  const items = React.useMemo(
    () => readingsQuery.data?.items ?? [],
    [readingsQuery.data?.items],
  );
  const stats = React.useMemo(() => computeMonitoringStatistics(items), [items]);
  const hasMore = Boolean(readingsQuery.data?.next_cursor);

  const handleRangeChange = (next: TimeRangeKey) => {
    setTimeRange(next);
    setCursor(undefined);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-[var(--text-primary)]">
            Giám sát cảm biến
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Thống kê được tính trên các mẫu hợp lệ đã tải theo quy tắc chất lượng Contract 4.
          </p>
        </div>

        <TimeRangeSelector value={timeRange} onChange={handleRangeChange} />
      </div>

      {readingsQuery.isLoading ? (
        <LoadingBlock label="Đang tải dữ liệu giám sát..." />
      ) : readingsQuery.isError ? (
        <ErrorState
          message={
            readingsQuery.error instanceof Error
              ? readingsQuery.error.message
              : 'Không thể tải dữ liệu cảm biến.'
          }
          onRetry={() => void readingsQuery.refetch()}
        />
      ) : (
        <>
          {/* Statistics Summary (Contract 4 compliant) */}
          <section
            aria-label="Thống kê mẫu đã tải"
            className="grid grid-cols-1 gap-4 md:grid-cols-2"
          >
            {/* Temperature stats */}
            <div className="rounded-xl border border-[var(--border-default)] bg-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-heading text-base font-semibold text-[var(--text-primary)]">
                  Nhiệt độ nước (°C)
                </h2>
                <span className="text-xs text-[var(--text-muted)]">
                  Trên {stats.totalSamples} mẫu đã tải
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3 border-t border-[var(--border-default)] pt-3">
                <div>
                  <div className="text-xs text-[var(--text-muted)]">Thấp nhất</div>
                  <div className="mt-0.5 font-measurement text-base font-semibold">
                    {formatTemperature(stats.temperature.min)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[var(--text-muted)]">Trung bình</div>
                  <div className="mt-0.5 font-measurement text-base font-semibold">
                    {formatTemperature(stats.temperature.avg)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[var(--text-muted)]">Cao nhất</div>
                  <div className="mt-0.5 font-measurement text-base font-semibold">
                    {formatTemperature(stats.temperature.max)}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1 text-xs">
                <StatusBadge tone="healthy" label={`Hợp lệ: ${stats.temperature.validCount}`} />
                <StatusBadge tone="critical" label={`Lỗi: ${stats.temperature.errorCount}`} />
                <StatusBadge tone="neutral" label={`Thiếu: ${stats.temperature.missingCount}`} />
              </div>
            </div>

            {/* pH stats */}
            <div className="rounded-xl border border-[var(--border-default)] bg-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-heading text-base font-semibold text-[var(--text-primary)]">
                  Độ pH nước
                </h2>
                <span className="text-xs text-[var(--text-muted)]">
                  Trên {stats.totalSamples} mẫu đã tải
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3 border-t border-[var(--border-default)] pt-3">
                <div>
                  <div className="text-xs text-[var(--text-muted)]">Thấp nhất</div>
                  <div className="mt-0.5 font-measurement text-base font-semibold">
                    {formatPh(stats.ph.min)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[var(--text-muted)]">Trung bình</div>
                  <div className="mt-0.5 font-measurement text-base font-semibold">
                    {formatPh(stats.ph.avg)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[var(--text-muted)]">Cao nhất</div>
                  <div className="mt-0.5 font-measurement text-base font-semibold">
                    {formatPh(stats.ph.max)}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1 text-xs">
                <StatusBadge tone="healthy" label={`Hợp lệ: ${stats.ph.validCount}`} />
                <StatusBadge tone="critical" label={`Lỗi: ${stats.ph.errorCount}`} />
                <StatusBadge tone="neutral" label={`Thiếu: ${stats.ph.missingCount}`} />
                {stats.ph.excludedQualityCount > 0 && (
                  <StatusBadge
                    tone="warning"
                    label={`Loại chất lượng: ${stats.ph.excludedQualityCount}`}
                  />
                )}
              </div>
            </div>
          </section>

          {/* Dual independent charts */}
          <section className="space-y-5">
            <div className="rounded-xl border border-[var(--border-default)] bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-heading text-base font-semibold text-[var(--text-primary)]">
                  Biểu đồ nhiệt độ (°C)
                </h3>
                <span className="text-xs text-[var(--text-muted)]">
                  Vùng xanh: {referenceRanges.tempMin}–{referenceRanges.tempMax} °C
                </span>
              </div>
              <HistoricalSensorChart
                items={items}
                metric="temperature"
                ranges={referenceRanges}
                height={260}
              />
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-heading text-base font-semibold text-[var(--text-primary)]">
                  Biểu đồ độ pH
                </h3>
                <span className="text-xs text-[var(--text-muted)]">
                  Vùng xanh: {referenceRanges.phMin}–{referenceRanges.phMax} pH
                </span>
              </div>
              <HistoricalSensorChart
                items={items}
                metric="ph"
                ranges={referenceRanges}
                height={260}
              />
            </div>
          </section>

          {hasMore && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setCursor(readingsQuery.data?.next_cursor ?? undefined)}
                className="min-h-[44px] rounded-lg border border-[var(--border-default)] bg-white px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                Tải trang tiếp theo
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
