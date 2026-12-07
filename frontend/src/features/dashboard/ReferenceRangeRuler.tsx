import { computeRulerPosition } from '@/lib/aquarium-status';
import { cn } from '@/lib/cn';

export interface ReferenceRangeRulerProps {
  label: string;
  value: number | null;
  domainMin: number;
  domainMax: number;
  refMin: number;
  refMax: number;
  unitLabel: string;
  isStale?: boolean;
  isOutOfRange?: boolean;
}

export function ReferenceRangeRuler({
  label,
  value,
  domainMin,
  domainMax,
  refMin,
  refMax,
  unitLabel,
  isStale = false,
  isOutOfRange = false,
}: ReferenceRangeRulerProps) {
  const pos = computeRulerPosition(value, domainMin, domainMax, refMin, refMax);
  if (!pos) return null;

  const hasMarker = value !== null && Number.isFinite(value);

  return (
    <div className="space-y-2" aria-label={label}>
      <div className="relative h-5 flex items-center">
        {/* Track */}
        <div className="relative h-2 w-full rounded-full bg-white/75 border border-[var(--water-boundary)]">
          {/* Reference range band */}
          <div
            className="absolute top-0 bottom-0 rounded-full bg-[var(--water-range)]/55"
            style={{
              left: `${pos.rangeStartPercent}%`,
              width: `${pos.rangeWidthPercent}%`,
            }}
          />
        </div>

        {/* Measurement marker — omitted when no valid value exists */}
        {hasMarker && (
          <div
            data-testid="ruler-marker"
            className={cn(
              'absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm transition-[left,background-color] duration-300 ease-out',
              isStale
                ? 'bg-[var(--status-warning)]'
                : isOutOfRange
                  ? 'bg-[var(--status-critical)]'
                  : 'bg-[var(--brand-primary)]',
            )}
            style={{ left: `${pos.percent}%` }}
            title={`${value} ${unitLabel}`}
          />
        )}
      </div>

      <div className="flex items-center justify-between font-measurement text-[11px] text-[var(--text-muted)]">
        <span>{domainMin}</span>
        {hasMarker && (pos.clampedLow || pos.clampedHigh) && (
          <span className="font-body text-[11px] font-medium text-[var(--status-critical)]">
            {pos.clampedLow ? `Thấp hơn thang đo (<${domainMin})` : `Vượt thang đo (>${domainMax})`}
          </span>
        )}
        <span>{domainMax}</span>
      </div>

      <p className="text-xs text-[var(--text-secondary)]">
        Tham chiếu {refMin}–{refMax}
        {unitLabel === '°C' ? '°C' : ''}
      </p>
    </div>
  );
}
