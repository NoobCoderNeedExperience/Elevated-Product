import { ArrowUpRight, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/cn';
import { IslandActivityIcon } from './CompactIsland';
import type { IslandActivity } from './island.types';

export function ExpandedIsland({
  activity,
  secondary,
  tankId,
  onCollapse,
  onNavigate,
}: {
  activity: IslandActivity | null;
  secondary: IslandActivity | null;
  tankId: string;
  onCollapse: () => void;
  onNavigate: (to: string) => void;
}) {
  return (
    <div className="flex h-full w-full flex-col justify-between p-4 text-[var(--island-text)]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
            <IslandActivityIcon activity={activity} className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-measurement text-[11px] font-medium uppercase tracking-wider text-slate-400">
                {activity?.tankId ?? tankId}
              </span>
              {activity?.statusLabel && (
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                    activity.tone === 'critical'
                      ? 'bg-rose-500/20 text-rose-300'
                      : activity.tone === 'warning'
                        ? 'bg-amber-500/20 text-amber-300'
                        : activity.tone === 'healthy'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : activity.tone === 'active'
                            ? 'bg-teal-500/20 text-teal-300'
                            : 'bg-white/10 text-slate-300',
                  )}
                >
                  {activity.statusLabel}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm font-semibold leading-snug text-white truncate">
              {activity?.title ?? 'Trạng thái bể cá'}
            </p>
            {activity?.description && (
              <p className="mt-0.5 text-xs leading-relaxed text-slate-300 line-clamp-2">
                {activity.description}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onCollapse}
          aria-label="Thu gọn Dynamic Island"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white cursor-pointer"
        >
          <ChevronUp className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {activity?.isIndeterminate && (
        <div
          aria-hidden="true"
          className="relative h-1 w-full overflow-hidden rounded-full bg-white/10"
        >
          <div className="animate-island-indeterminate h-full w-1/3 rounded-full bg-teal-400" />
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        {secondary ? (
          <button
            type="button"
            onClick={() => secondary.actionTo && onNavigate(secondary.actionTo)}
            className="flex min-w-0 items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/15 cursor-pointer"
          >
            <IslandActivityIcon activity={secondary} className="h-3.5 w-3.5" />
            <span className="truncate">{secondary.title}</span>
          </button>
        ) : (
          <span className="font-measurement text-xs text-slate-400">
            {activity?.metricText ?? ''}
          </span>
        )}

        {activity?.actionTo && (
          <button
            type="button"
            onClick={() => onNavigate(activity.actionTo!)}
            className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-white hover:bg-white/25 cursor-pointer"
          >
            <span>{activity.actionLabel ?? 'Mở'}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
