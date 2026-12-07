import * as React from 'react';
import { Link } from 'react-router-dom';
import { useSelectedTank } from '@/app/providers/selected-tank-context';
import { ConnectionBanner } from '@/components/feedback/ConnectionBanner';
import { ErrorState, LoadingBlock } from '@/components/feedback/StateViews';
import { GlassSegmentedControl } from '@/components/liquid-glass/GlassSegmentedControl';
import {
  HistoricalSensorChart,
  TimeRangeSelector,
  type TimeRangeKey,
} from '@/features/monitoring/HistoricalSensorChart';
import {
  useFeedCommands,
  useFeedingSchedule,
  useLatestTelemetry,
  useTankReadings,
} from '@/hooks/useAquariumQueries';
import { AppApiError } from '@/services/api/errors';
import { FeedingSummaryStrip } from './FeedingSummaryStrip';
import { WaterProfile } from './WaterProfile';

function getFromIso(range: TimeRangeKey): string {
  const now = Date.now();
  const hours = range === '1h' ? 1 : range === '24h' ? 24 : 24 * 7;
  return new Date(now - hours * 60 * 60 * 1000).toISOString();
}

export function DashboardPage() {
  const { selectedTankId, referenceRanges } = useSelectedTank();
  const [metric, setMetric] = React.useState<'temperature' | 'ph'>('temperature');
  const [timeRange, setTimeRange] = React.useState<TimeRangeKey>('24h');

  const latestQuery = useLatestTelemetry(selectedTankId);
  const readingsFrom = React.useMemo(() => getFromIso(timeRange), [timeRange]);
  const readingsQuery = useTankReadings(selectedTankId, { from: readingsFrom, limit: 120 });
  const commandsQuery = useFeedCommands(selectedTankId, { limit: 10 });
  const scheduleQuery = useFeedingSchedule(selectedTankId);

  const isForbidden =
    latestQuery.error instanceof AppApiError && latestQuery.error.kind === 'forbidden';

  if (isForbidden) {
    return (
      <div className="space-y-6">
        <h1 className="font-heading text-2xl font-bold text-[var(--text-primary)]">
          Tổng quan bể cá
        </h1>
        <ErrorState
          title="Không có quyền truy cập"
          message={`Không có quyền truy cập bể ${selectedTankId}. Vui lòng kiểm tra phân quyền tài khoản hoặc chọn bể khác.`}
        />
      </div>
    );
  }

  const deviceId = readingsQuery.data?.items[readingsQuery.data.items.length - 1]?.device_id;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-heading text-[28px] sm:text-[34px] font-bold tracking-tight text-[var(--text-primary)]">
          Tổng quan bể cá
        </h1>
        <Link
          to="/alerts"
          className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--brand-primary)]"
        >
          Xem cảnh báo & hoạt động
        </Link>
      </div>

      <ConnectionBanner
        deviceOnline={latestQuery.data?.device_online ?? true}
        isError={latestQuery.isError}
        errorMessage={
          latestQuery.error instanceof Error ? latestQuery.error.message : undefined
        }
        onRetry={() => void latestQuery.refetch()}
      />

      {latestQuery.isLoading ? (
        <LoadingBlock label="Đang tải dữ liệu môi trường nước..." />
      ) : (
        <WaterProfile
          latest={latestQuery.data}
          ranges={referenceRanges}
          deviceId={deviceId}
        />
      )}

      <FeedingSummaryStrip
        tankId={selectedTankId}
        deviceOnline={latestQuery.data?.device_online ?? false}
        commands={commandsQuery.data?.items}
        schedule={scheduleQuery.data}
      />

      <section aria-label="Diễn biến chất lượng nước" className="space-y-4 pt-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-heading text-lg font-semibold text-[var(--text-primary)]">
              Diễn biến chất lượng nước
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Dữ liệu lịch sử giữ nguyên khoảng trống khi cảm biến lỗi hoặc thiếu mẫu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <GlassSegmentedControl<'temperature' | 'ph'>
              ariaLabel="Chọn chỉ số"
              value={metric}
              onChange={setMetric}
              options={[
                { value: 'temperature', label: 'Nhiệt độ' },
                { value: 'ph', label: 'Độ pH' },
              ]}
            />

            <TimeRangeSelector value={timeRange} onChange={setTimeRange} />
          </div>
        </div>

        {readingsQuery.isLoading ? (
          <LoadingBlock label="Đang tải biểu đồ lịch sử..." />
        ) : readingsQuery.isError ? (
          <ErrorState
            message={
              readingsQuery.error instanceof Error
                ? readingsQuery.error.message
                : 'Không thể tải dữ liệu lịch sử.'
            }
            onRetry={() => void readingsQuery.refetch()}
          />
        ) : (
          <div className="rounded-xl border border-[var(--border-default)] bg-white p-4 sm:p-5">
            <HistoricalSensorChart
              items={readingsQuery.data?.items ?? []}
              metric={metric}
              ranges={referenceRanges}
              height={250}
            />
          </div>
        )}
      </section>
    </div>
  );
}
