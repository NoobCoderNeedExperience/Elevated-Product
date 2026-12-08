import {
  AlertCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  Utensils,
} from 'lucide-react';
import * as React from 'react';
import { useSelectedTank } from '@/app/providers/selected-tank-context';
import { ConnectionBanner } from '@/components/feedback/ConnectionBanner';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/feedback/StateViews';
import { Button } from '@/components/ui/Button';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { useFeedCommands, useLatestTelemetry } from '@/hooks/useAquariumQueries';
import { cn } from '@/lib/cn';
import { formatRelativeTimeVi, formatTimestampVi } from '@/lib/format';
import type { FeedCommandStatus } from '@/types/aquarium';
import { FeedingConfirmDialog } from './FeedingConfirmDialog';
import {
  FEED_STATUS_LABELS_VI,
  mapFeedReasonVi,
  useFeedingCommandMachine,
  type FeedingMachineState,
} from './useFeedingCommandMachine';

function statusToTone(status: FeedCommandStatus | FeedingMachineState): StatusTone {
  switch (status) {
    case 'completed':
      return 'healthy';
    case 'pending':
    case 'accepted':
    case 'submitting':
    case 'duplicate':
      return 'warning';
    case 'blocked':
    case 'failed':
    case 'expired':
    case 'ambiguous_error':
      return 'critical';
    default:
      return 'neutral';
  }
}

export function FeedingPage() {
  const { selectedTankId } = useSelectedTank();
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  const latestQuery = useLatestTelemetry(selectedTankId);
  const historyQuery = useFeedCommands(selectedTankId, { limit: 20 });
  const { command, status, isInFlight, submitFeedCommand, recheckStatus, resetMachine } =
    useFeedingCommandMachine(selectedTankId);

  const deviceOnline = latestQuery.data?.device_online ?? false;
  const lastCompleted = React.useMemo(
    () => historyQuery.data?.items.find((c) => c.status === 'completed') ?? null,
    [historyQuery.data?.items],
  );

  const handleConfirm = async () => {
    setConfirmOpen(false);
    await submitFeedCommand();
  };

  const timelineSteps = React.useMemo(() => {
    const isTerminal =
      status === 'completed' ||
      status === 'blocked' ||
      status === 'failed' ||
      status === 'expired' ||
      status === 'duplicate';

    return [
      {
        key: 'submit',
        title: 'Gửi yêu cầu tới máy chủ',
        done: status !== 'idle' && status !== 'submitting',
        active: status === 'submitting',
      },
      {
        key: 'pending',
        title: 'Chờ ESP32 nhận lệnh',
        done:
          status === 'accepted' || isTerminal,
        active: status === 'pending',
      },
      {
        key: 'accepted',
        title: 'ESP32 đã nhận lệnh',
        done: isTerminal,
        active: status === 'accepted',
      },
      {
        key: 'terminal',
        title: isTerminal ? FEED_STATUS_LABELS_VI[status] : 'Kết quả chu trình servo',
        done: isTerminal,
        active: false,
      },
    ];
  }, [status]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-bold text-[var(--text-primary)]">
          Cho cá ăn
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Gửi lệnh cho ăn thủ công và theo dõi xác nhận thực thi từ ESP32.
        </p>
      </div>

      <ConnectionBanner
        deviceOnline={latestQuery.data?.device_online ?? true}
        isError={latestQuery.isError}
        onRetry={() => void latestQuery.refetch()}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left column: Manual feeding & command timeline */}
        <div className="space-y-5 lg:col-span-5">
          <section className="rounded-xl border border-[var(--border-default)] bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-heading text-base font-semibold text-[var(--text-primary)]">
                  Điều khiển thủ công
                </h2>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Bể mục tiêu: <span className="font-measurement font-semibold">{selectedTankId}</span>
                </p>
              </div>
              <StatusBadge
                tone={deviceOnline ? 'healthy' : 'offline'}
                label={deviceOnline ? 'ESP32 sẵn sàng' : 'ESP32 ngoại tuyến'}
              />
            </div>

            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)] space-y-1">
              <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <ShieldAlert className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                <span>Điều kiện an toàn tại ESP32</span>
              </div>
              <p>• Nhiệt độ tại chỗ phải hợp lệ (≤ 2 giây) và nằm trong 24–28 °C.</p>
              <p>• Giãn cách tối thiểu 5 phút giữa hai lần chạy servo.</p>
              <p>• Hoàn tất chỉ xác nhận chu trình servo, không đo lượng thức ăn thực tế rơi.</p>
            </div>

            {lastCompleted && (
              <div className="text-xs text-[var(--text-secondary)]">
                Lần hoàn tất gần nhất:{' '}
                <span className="font-measurement font-medium text-[var(--text-primary)]">
                  {formatTimestampVi(lastCompleted.reported_at ?? lastCompleted.created_at)}
                </span>{' '}
                ({formatRelativeTimeVi(lastCompleted.reported_at ?? lastCompleted.created_at)})
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                onClick={() => setConfirmOpen(true)}
                disabled={!deviceOnline || isInFlight}
                className="w-full sm:w-auto"
              >
                <Utensils className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{isInFlight ? 'Đang theo dõi lệnh...' : 'Cho cá ăn ngay'}</span>
              </Button>

              {command && !isInFlight && (
                <Button variant="ghost" onClick={resetMachine}>
                  Đặt lại trạng thái
                </Button>
              )}
            </div>
          </section>

          {/* Command Progression Timeline */}
          {command && (
            <section
              aria-live="polite"
              aria-label="Tiến trình lệnh cho ăn"
              className="rounded-xl border border-[var(--border-default)] bg-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-heading text-sm font-semibold text-[var(--text-primary)]">
                  Tiến trình lệnh hiện tại
                </h3>
                <StatusBadge tone={statusToTone(status)} label={status} />
              </div>

              {command.commandId && (
                <div className="font-measurement text-xs text-[var(--text-muted)]">
                  Mã lệnh: {command.commandId}
                </div>
              )}

              <ol className="space-y-3 border-l-2 border-[var(--border-default)] pl-4">
                {timelineSteps.map((step) => (
                  <li key={step.key} className="relative">
                    <span
                      className={cn(
                        'absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white',
                        step.done
                          ? 'bg-[var(--brand-primary)]'
                          : step.active
                            ? 'bg-[var(--status-warning)]'
                            : 'bg-slate-300',
                      )}
                    />
                    <div
                      className={cn(
                        'text-sm',
                        step.done || step.active
                          ? 'font-medium text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)]',
                      )}
                    >
                      {step.title}
                    </div>
                  </li>
                ))}
              </ol>

              <p className="text-sm font-medium text-[var(--text-primary)]">
                {FEED_STATUS_LABELS_VI[status]}
              </p>

              {command.reason && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
                  <span>{mapFeedReasonVi(command.reason)}</span>
                </div>
              )}

              {command.errorMessage && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
                  <span>{command.errorMessage}</span>
                </div>
              )}

              {(status === 'poll_timeout' || (command.commandId && !isInFlight)) && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void recheckStatus()}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Kiểm tra lại trạng thái (GET)
                </Button>
              )}

              {status === 'ambiguous_error' && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void historyQuery.refetch()}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Kiểm tra lịch sử lệnh (GET)
                </Button>
              )}
            </section>
          )}
        </div>

        {/* Right column: Feeding History */}
        <div className="lg:col-span-7">
          <section className="rounded-xl border border-[var(--border-default)] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-base font-semibold text-[var(--text-primary)]">
                Lịch sử lệnh cho ăn
              </h2>
              <button
                type="button"
                onClick={() => void historyQuery.refetch()}
                className="text-xs font-medium text-[var(--brand-primary)] hover:underline cursor-pointer"
              >
                Làm mới
              </button>
            </div>

            {historyQuery.isLoading ? (
              <LoadingBlock label="Đang tải lịch sử cho ăn..." />
            ) : historyQuery.isError ? (
              <ErrorState
                message={
                  historyQuery.error instanceof Error
                    ? historyQuery.error.message
                    : 'Không thể tải lịch sử lệnh cho ăn.'
                }
                onRetry={() => void historyQuery.refetch()}
              />
            ) : !historyQuery.data?.items.length ? (
              <EmptyState
                title="Chưa có lệnh cho ăn nào"
                description="Các lệnh cho ăn thủ công và theo lịch sẽ hiển thị tại đây."
              />
            ) : (
              <div className="divide-y divide-[var(--border-default)]">
                {historyQuery.data.items.map((item) => (
                  <div
                    key={item.command_id}
                    className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-measurement text-xs font-semibold text-[var(--text-primary)]">
                          {item.command_id}
                        </span>
                        <span className="text-xs text-[var(--text-muted)]">
                          {item.source === 'manual' ? 'Thủ công' : 'Theo lịch'}
                        </span>
                      </div>
                      <div className="font-measurement text-xs text-[var(--text-secondary)]">
                        {formatTimestampVi(item.reported_at ?? item.created_at)}
                      </div>
                      {item.reason && (
                        <div className="text-xs text-[#DC2626]">
                          {mapFeedReasonVi(item.reason)}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {item.status === 'completed' && (
                        <CheckCircle2 className="h-4 w-4 text-[#16A34A]" aria-hidden="true" />
                      )}
                      <StatusBadge
                        tone={statusToTone(item.status)}
                        label={FEED_STATUS_LABELS_VI[item.status]}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <FeedingConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        tankId={selectedTankId}
        isSubmitting={status === 'submitting'}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
