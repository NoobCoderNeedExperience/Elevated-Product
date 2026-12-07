import { AlertCircle, CalendarClock, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { useSelectedTank } from '@/app/providers/selected-tank-context';
import { ErrorState, LoadingBlock } from '@/components/feedback/StateViews';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { useFeedingSchedule, useUpdateFeedingSchedule } from '@/hooks/useAquariumQueries';
import { cn } from '@/lib/cn';
import {
  computeNextScheduledRun,
  normalizeDaysOfWeek,
  normalizeTimes,
  validateScheduleInput,
  WEEKDAY_LABELS_VI,
} from '@/lib/schedule';

export function SchedulesPage() {
  const { selectedTankId } = useSelectedTank();
  const scheduleQuery = useFeedingSchedule(selectedTankId);
  const updateMutation = useUpdateFeedingSchedule(selectedTankId);

  const [enabled, setEnabled] = React.useState(false);
  const [daysOfWeek, setDaysOfWeek] = React.useState<number[]>([1, 2, 3, 4, 5, 6, 7]);
  const [times, setTimes] = React.useState<string[]>(['08:00', '18:00']);
  const [newTime, setNewTime] = React.useState('12:00');
  const [scheduleId, setScheduleId] = React.useState('sched-01');
  const [saveSuccess, setSaveSuccess] = React.useState(false);

  React.useEffect(() => {
    if (!scheduleQuery.data) return;
    setEnabled(scheduleQuery.data.enabled);
    setDaysOfWeek(
      scheduleQuery.data.days_of_week.length > 0
        ? normalizeDaysOfWeek(scheduleQuery.data.days_of_week)
        : [1, 2, 3, 4, 5, 6, 7],
    );
    setTimes(
      scheduleQuery.data.times.length > 0 ? normalizeTimes(scheduleQuery.data.times) : ['08:00'],
    );
    setScheduleId(scheduleQuery.data.schedule_id ?? 'sched-01');
  }, [scheduleQuery.data]);

  const isDirty = React.useMemo(() => {
    if (!scheduleQuery.data) return false;
    const origDays = normalizeDaysOfWeek(scheduleQuery.data.days_of_week);
    const origTimes = normalizeTimes(scheduleQuery.data.times);
    return (
      enabled !== scheduleQuery.data.enabled ||
      JSON.stringify(normalizeDaysOfWeek(daysOfWeek)) !== JSON.stringify(origDays) ||
      JSON.stringify(normalizeTimes(times)) !== JSON.stringify(origTimes)
    );
  }, [daysOfWeek, enabled, scheduleQuery.data, times]);

  const validation = React.useMemo(
    () => validateScheduleInput({ enabled, days_of_week: daysOfWeek, times }),
    [daysOfWeek, enabled, times],
  );

  const nextRun = React.useMemo(
    () =>
      computeNextScheduledRun({
        enabled,
        days_of_week: daysOfWeek,
        times,
      }),
    [daysOfWeek, enabled, times],
  );

  const toggleDay = (day: number) => {
    setSaveSuccess(false);
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : normalizeDaysOfWeek([...prev, day]),
    );
  };

  const addTime = () => {
    setSaveSuccess(false);
    const trimmed = newTime.trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) return;
    setTimes((prev) => normalizeTimes([...prev, trimmed]));
  };

  const removeTime = (t: string) => {
    setSaveSuccess(false);
    setTimes((prev) => prev.filter((x) => x !== t));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validation.valid) return;
    setSaveSuccess(false);
    await updateMutation.mutateAsync({
      schedule_id: scheduleId,
      enabled,
      timezone: 'Asia/Ho_Chi_Minh',
      days_of_week: normalizeDaysOfWeek(daysOfWeek),
      times: normalizeTimes(times),
    });
    setSaveSuccess(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-[var(--text-primary)]">
            Lịch cho ăn
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Máy chủ backend tự động kích hoạt lịch theo múi giờ Asia/Ho_Chi_Minh, kể cả khi đóng
            trình duyệt.
          </p>
        </div>
        {isDirty && (
          <span className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900">
            Có thay đổi chưa lưu
          </span>
        )}
      </div>

      {scheduleQuery.isLoading ? (
        <LoadingBlock label="Đang tải lịch cho ăn..." />
      ) : scheduleQuery.isError ? (
        <ErrorState
          message={
            scheduleQuery.error instanceof Error
              ? scheduleQuery.error.message
              : 'Không thể tải lịch cho ăn.'
          }
          onRetry={() => void scheduleQuery.refetch()}
        />
      ) : (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-[var(--border-default)] bg-white p-6 space-y-6"
        >
          {/* Enable Switch */}
          <div className="flex items-center justify-between gap-4 border-b border-[var(--border-default)] pb-5">
            <div>
              <label
                htmlFor="schedule-enabled"
                className="font-heading text-base font-semibold text-[var(--text-primary)]"
              >
                Bật lịch cho ăn tự động
              </label>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Múi giờ cố định: <span className="font-measurement">Asia/Ho_Chi_Minh</span>
              </p>
            </div>
            <Switch
              id="schedule-enabled"
              checked={enabled}
              onCheckedChange={(val) => {
                setSaveSuccess(false);
                setEnabled(val);
              }}
            />
          </div>

          {/* Days of week */}
          <div className="space-y-3">
            <div className="text-sm font-medium text-[var(--text-primary)]">Các ngày trong tuần</div>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                const selected = daysOfWeek.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleDay(day)}
                    className={cn(
                      'min-h-[44px] rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer',
                      selected
                        ? 'border-[var(--brand-primary)] bg-[var(--water-surface)] text-[var(--brand-primary)]'
                        : 'border-[var(--border-default)] bg-white text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]',
                    )}
                  >
                    {WEEKDAY_LABELS_VI[day]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Times */}
          <div className="space-y-3">
            <div className="text-sm font-medium text-[var(--text-primary)]">
              Khung giờ cho ăn (HH:mm)
            </div>

            <div className="flex flex-wrap gap-2">
              {times.map((t) => (
                <div
                  key={t}
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5"
                >
                  <span className="font-measurement text-sm font-medium text-[var(--text-primary)]">
                    {t}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeTime(t)}
                    aria-label={`Xóa khung giờ ${t}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-white hover:text-[#DC2626] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label htmlFor="new-feed-time" className="sr-only">
                Thêm khung giờ mới
              </label>
              <input
                id="new-feed-time"
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="min-h-[44px] rounded-lg border border-[var(--border-default)] bg-white px-3 py-2 font-measurement text-sm text-[var(--text-primary)]"
              />
              <Button type="button" variant="secondary" onClick={addTime}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Thêm giờ
              </Button>
            </div>
          </div>

          {/* Next Run Preview */}
          <div className="flex items-start gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4">
            <CalendarClock
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-primary)]"
              aria-hidden="true"
            />
            <div>
              <div className="text-xs text-[var(--text-muted)]">Lần chạy kế tiếp dự kiến</div>
              <div className="mt-0.5 font-measurement text-sm font-semibold text-[var(--text-primary)]">
                {enabled
                  ? nextRun?.label ?? 'Chưa có khung giờ hợp lệ'
                  : 'Lịch đang tắt — sẽ không tự động cho ăn'}
              </div>
            </div>
          </div>

          {/* Validation Errors */}
          {!validation.valid && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900 space-y-1"
            >
              {validation.errors.map((err) => (
                <div key={err} className="flex items-center gap-2">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" aria-hidden="true" />
                  <span>{err}</span>
                </div>
              ))}
            </div>
          )}

          {updateMutation.isError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
            >
              {updateMutation.error instanceof Error
                ? updateMutation.error.message
                : 'Không thể lưu lịch cho ăn.'}
            </div>
          )}

          {saveSuccess && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
              <span>Đã lưu lịch cho ăn thành công.</span>
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              disabled={!validation.valid || updateMutation.isPending}
            >
              {updateMutation.isPending ? 'Đang lưu...' : 'Lưu lịch cho ăn'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
