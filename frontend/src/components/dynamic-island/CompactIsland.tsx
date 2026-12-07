import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Droplets,
  Fish,
  Loader2,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type { IslandActivity, IslandTone } from './island.types';

export function IslandActivityIcon({
  activity,
  className,
}: {
  activity: IslandActivity | null;
  className?: string;
}) {
  if (!activity) {
    return <Droplets className={cn('h-4 w-4 text-teal-400 shrink-0', className)} aria-hidden="true" />;
  }

  const toneColor: Record<IslandTone, string> = {
    neutral: 'text-slate-300',
    healthy: 'text-emerald-400',
    warning: 'text-amber-400',
    critical: 'text-rose-400',
    active: 'text-teal-400',
  };

  const color = toneColor[activity.tone ?? 'neutral'];

  if (activity.isIndeterminate) {
    return <Loader2 className={cn('h-4 w-4 animate-spin shrink-0', color, className)} aria-hidden="true" />;
  }

  switch (activity.kind) {
    case 'connection':
      return <WifiOff className={cn('h-4 w-4 shrink-0', color, className)} aria-hidden="true" />;
    case 'authentication':
      return <ShieldAlert className={cn('h-4 w-4 shrink-0', color, className)} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle className={cn('h-4 w-4 shrink-0', color, className)} aria-hidden="true" />;
    case 'feeding':
      return <Fish className={cn('h-4 w-4 shrink-0', color, className)} aria-hidden="true" />;
    case 'feedback':
      return <CheckCircle2 className={cn('h-4 w-4 shrink-0', color, className)} aria-hidden="true" />;
    case 'schedule':
      return <Clock className={cn('h-4 w-4 shrink-0', color, className)} aria-hidden="true" />;
    default:
      return <Droplets className={cn('h-4 w-4 shrink-0', color, className)} aria-hidden="true" />;
  }
}

export function CompactIsland({
  activity,
  minimal = false,
}: {
  activity: IslandActivity | null;
  minimal?: boolean;
}) {
  if (minimal) {
    return (
      <div className="flex h-full w-full items-center justify-between gap-2 px-3.5 text-xs font-medium text-[var(--island-text)]">
        <div className="flex items-center gap-1.5 min-w-0">
          <IslandActivityIcon activity={activity} className="h-3.5 w-3.5" />
          <span className="truncate">{activity?.statusLabel ?? 'Ổn định'}</span>
        </div>
        {activity?.metricText && (
          <span className="font-measurement text-[11px] text-slate-300 shrink-0">
            {activity.metricText.split('·')[0].trim()}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-between gap-2.5 px-4 text-xs font-medium text-[var(--island-text)]">
      <div className="flex items-center gap-2 min-w-0">
        <IslandActivityIcon activity={activity} />
        <span className="truncate">
          {activity ? activity.title : 'Đang kết nối...'}
        </span>
      </div>

      {activity?.metricText ? (
        <span className="font-measurement text-[11px] text-slate-300 shrink-0">
          {activity.metricText}
        </span>
      ) : activity?.statusLabel ? (
        <span
          className={cn(
            'rounded-full px-2 py-0.5 text-[10px] font-semibold shrink-0',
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
      ) : null}
    </div>
  );
}
