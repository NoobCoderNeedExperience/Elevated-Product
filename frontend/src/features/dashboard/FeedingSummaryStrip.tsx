import { CalendarClock, CheckCircle2, Utensils } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import {
  FEED_STATUS_LABELS_VI,
  useFeedingCommandMachine,
} from '@/features/feeding/useFeedingCommandMachine';
import { formatRelativeTimeVi, formatShortTimeVi } from '@/lib/format';
import { computeNextScheduledRun } from '@/lib/schedule';
import type { FeedCommandRecord, FeedingSchedule } from '@/types/aquarium';
import { FeedingConfirmDialog } from '../feeding/FeedingConfirmDialog';

export interface FeedingSummaryStripProps {
  tankId: string;
  deviceOnline: boolean;
  commands: FeedCommandRecord[] | undefined;
  schedule: FeedingSchedule | undefined;
}

export function FeedingSummaryStrip({
  tankId,
  deviceOnline,
  commands,
  schedule,
}: FeedingSummaryStripProps) {
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const { command, status, isInFlight, submitFeedCommand } = useFeedingCommandMachine(tankId);

  const lastCompleted = React.useMemo(
    () => commands?.find((c) => c.status === 'completed') ?? null,
    [commands],
  );

  const nextRun = React.useMemo(() => computeNextScheduledRun(schedule), [schedule]);

  const handleConfirm = async () => {
    setConfirmOpen(false);
    await submitFeedCommand();
  };

  const canFeed = deviceOnline && !isInFlight;

  return (
    <section
      aria-label="Tóm tắt cho cá ăn"
      className="border-y border-[var(--border-default)] bg-white px-5 py-4 sm:px-6"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:flex lg:items-center lg:gap-10">
          {/* Last completed feeding */}
          <div className="flex items-start gap-3">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
              aria-hidden="true"
            />
            <div>
              <div className="text-xs text-[var(--text-muted)]">Lần cho ăn hoàn tất gần nhất</div>
              <div className="mt-0.5 font-measurement text-sm font-medium text-[var(--text-primary)]">
                {lastCompleted
                  ? `${formatShortTimeVi(lastCompleted.reported_at ?? lastCompleted.created_at)} · ${formatRelativeTimeVi(lastCompleted.reported_at ?? lastCompleted.created_at)}`
                  : 'Chưa có dữ liệu'}
              </div>
            </div>
          </div>

          {/* Next scheduled feeding */}
          <div className="flex items-start gap-3">
            <CalendarClock
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
              aria-hidden="true"
            />
            <div>
              <div className="text-xs text-[var(--text-muted)]">Lịch kế tiếp</div>
              <div className="mt-0.5 font-measurement text-sm font-medium text-[var(--text-primary)]">
                {schedule?.enabled
                  ? nextRun?.label ?? 'Chưa có khung giờ phù hợp'
                  : 'Lịch đang tắt'}
              </div>
            </div>
          </div>
        </div>

        {/* Quick Feeding Control */}
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          {status !== 'idle' && (
            <Link
              to="/feeding"
              className="text-xs font-medium text-[var(--brand-primary)] underline-offset-4 hover:underline"
            >
              {FEED_STATUS_LABELS_VI[status]}
              {command?.commandId ? ` (${command.commandId})` : ''}
            </Link>
          )}
          <Button
            variant="primary"
            onClick={() => setConfirmOpen(true)}
            disabled={!canFeed}
            className="w-full sm:w-auto"
          >
            <Utensils className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isInFlight ? 'Đang xử lý lệnh...' : 'Cho cá ăn ngay'}</span>
          </Button>
        </div>
      </div>

      <FeedingConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        tankId={tankId}
        isSubmitting={status === 'submitting'}
        onConfirm={handleConfirm}
      />
    </section>
  );
}
