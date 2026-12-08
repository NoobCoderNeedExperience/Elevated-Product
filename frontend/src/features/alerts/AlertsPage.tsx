import { AlertCircle, AlertTriangle, CheckCircle2, History } from 'lucide-react';
import { useSelectedTank } from '@/app/providers/selected-tank-context';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/feedback/StateViews';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { FEED_STATUS_LABELS_VI, mapFeedReasonVi } from '@/features/feeding/useFeedingCommandMachine';
import { useFeedCommands, useLatestTelemetry, useTankAlerts } from '@/hooks/useAquariumQueries';
import { deriveTelemetryWarnings } from '@/lib/aquarium-status';
import { formatTimestampVi } from '@/lib/format';

export function AlertsPage() {
  const { selectedTankId, referenceRanges } = useSelectedTank();
  const latestQuery = useLatestTelemetry(selectedTankId);
  const alertsQuery = useTankAlerts(selectedTankId);
  const commandsQuery = useFeedCommands(selectedTankId, { limit: 20 });

  const telemetryWarnings = deriveTelemetryWarnings(latestQuery.data, referenceRanges);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-heading text-[28px] sm:text-[34px] font-bold tracking-tight text-[var(--text-primary)]">
          Cảnh báo & Hoạt động
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Theo dõi cảnh báo trực tiếp và lịch sử sự kiện cho ăn từ máy chủ.
        </p>
      </div>

      {/* Section 1: Current telemetry warnings */}
      <section aria-label="Cảnh báo hiện tại" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-xl sm:text-2xl font-semibold text-[var(--text-primary)]">
            Cảnh báo hiện tại
          </h2>
          {telemetryWarnings.length > 0 && (
            <StatusBadge
              tone="warning"
              label={`${telemetryWarnings.length} cảnh báo cần lưu ý`}
            />
          )}
        </div>

        {latestQuery.isLoading ? (
          <LoadingBlock label="Đang kiểm tra trạng thái telemetry..." />
        ) : latestQuery.isError ? (
          <ErrorState
            message={
              latestQuery.error instanceof Error
                ? latestQuery.error.message
                : 'Không thể tải trạng thái cảm biến hiện tại.'
            }
            onRetry={() => void latestQuery.refetch()}
          />
        ) : telemetryWarnings.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-[var(--badge-healthy-border)] bg-[var(--badge-healthy-bg)] p-4 text-sm text-[var(--text-primary)]">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--status-healthy)]" aria-hidden="true" />
            <span>Hiện tại không có cảnh báo bất thường về thiết bị hoặc chất lượng nước.</span>
          </div>
        ) : (
          <div className="space-y-3">
            {telemetryWarnings.map((w) => (
              <div
                key={w.id}
                className="rounded-xl border border-[var(--border-default)] bg-white p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {w.severity === 'critical' ? (
                      <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
                    ) : (
                      <AlertTriangle
                        className="h-4 w-4 shrink-0 text-[#D97706]"
                        aria-hidden="true"
                      />
                    )}
                    <h3 className="font-heading text-sm font-semibold text-[var(--text-primary)]">
                      {w.title}
                    </h3>
                  </div>
                  <StatusBadge
                    tone={w.severity === 'critical' ? 'critical' : 'warning'}
                    label={w.severity === 'critical' ? 'Nghiêm trọng' : 'Cảnh báo'}
                  />
                </div>
                <p className="text-sm text-[var(--text-secondary)]">{w.description}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  Hướng xử lý: {w.nextStep}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Backend persistent alerts if returned */}
        {alertsQuery.data && alertsQuery.data.items.length > 0 && (
          <div className="space-y-2 pt-2">
            <h3 className="text-sm font-medium text-[var(--text-secondary)]">
              Cảnh báo ghi nhận trên máy chủ
            </h3>
            <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-white">
              {alertsQuery.data.items.map((a) => (
                <div
                  key={a.alert_id}
                  className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">{a.message}</div>
                    <div className="font-measurement text-xs text-[var(--text-muted)]">
                      {formatTimestampVi(a.updated_at)} · {a.device_id}
                    </div>
                  </div>
                  <StatusBadge
                    tone={a.status === 'active' ? 'warning' : 'healthy'}
                    label={a.status === 'active' ? 'Đang mở' : 'Đã xử lý'}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Section 2: Historical feeding events */}
      <section aria-label="Hoạt động cho ăn gần đây" className="space-y-4">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
          <h2 className="font-heading text-lg font-semibold text-[var(--text-primary)]">
            Lịch sử sự kiện cho ăn (từ máy chủ)
          </h2>
        </div>

        {commandsQuery.isLoading ? (
          <LoadingBlock label="Đang tải lịch sử sự kiện cho ăn..." />
        ) : commandsQuery.isError ? (
          <ErrorState
            message={
              commandsQuery.error instanceof Error
                ? commandsQuery.error.message
                : 'Không thể tải lịch sử sự kiện cho ăn.'
            }
            onRetry={() => void commandsQuery.refetch()}
          />
        ) : !commandsQuery.data?.items.length ? (
          <EmptyState
            title="Chưa có sự kiện cho ăn"
            description="Lịch sử lệnh cho ăn thủ công và tự động sẽ hiển thị tại đây."
          />
        ) : (
          <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-white">
            {commandsQuery.data.items.map((cmd) => (
              <div
                key={cmd.command_id}
                className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-measurement text-xs font-semibold text-[var(--text-primary)]">
                      {cmd.command_id}
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">
                      {cmd.source === 'manual' ? 'Thủ công' : 'Theo lịch'}
                    </span>
                  </div>
                  <div className="font-measurement text-xs text-[var(--text-secondary)]">
                    {formatTimestampVi(cmd.reported_at ?? cmd.created_at)}
                  </div>
                  {cmd.reason && (
                    <div className="text-xs text-[#DC2626]">{mapFeedReasonVi(cmd.reason)}</div>
                  )}
                </div>

                <StatusBadge
                  tone={
                    cmd.status === 'completed'
                      ? 'healthy'
                      : cmd.status === 'blocked' || cmd.status === 'failed' || cmd.status === 'expired'
                        ? 'critical'
                        : 'warning'
                  }
                  label={FEED_STATUS_LABELS_VI[cmd.status]}
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
