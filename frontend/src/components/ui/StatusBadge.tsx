import { AlertCircle, AlertTriangle, CheckCircle2, Info, WifiOff } from 'lucide-react';
import { cn } from '@/lib/cn';

export type StatusTone = 'healthy' | 'warning' | 'critical' | 'offline' | 'neutral';

export interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  className?: string;
}

const toneStyles: Record<StatusTone, string> = {
  healthy:
    'bg-[var(--badge-healthy-bg)] text-[var(--badge-healthy-text)] border-[var(--badge-healthy-border)]',
  warning:
    'bg-[var(--badge-warning-bg)] text-[var(--badge-warning-text)] border-[var(--badge-warning-border)]',
  critical:
    'bg-[var(--badge-critical-bg)] text-[var(--badge-critical-text)] border-[var(--badge-critical-border)]',
  offline:
    'bg-[var(--badge-neutral-bg)] text-[var(--badge-neutral-text)] border-[var(--badge-neutral-border)]',
  neutral:
    'bg-[var(--badge-neutral-bg)] text-[var(--badge-neutral-text)] border-[var(--badge-neutral-border)]',
};

const toneIcons: Record<StatusTone, typeof CheckCircle2> = {
  healthy: CheckCircle2,
  warning: AlertTriangle,
  critical: AlertCircle,
  offline: WifiOff,
  neutral: Info,
};

export function StatusBadge({ tone, label, className }: StatusBadgeProps) {
  const Icon = toneIcons[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap',
        toneStyles[tone],
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
