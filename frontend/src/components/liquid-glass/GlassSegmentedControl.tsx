import * as React from 'react';
import { useMotion } from '@/components/motion/motion-context';
import { cn } from '@/lib/cn';
import {
  LiquidGlassSelectionIndicator,
  type SelectionItemRect,
} from './LiquidGlassSelectionIndicator';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface GlassSegmentedControlProps<T extends string> {
  ariaLabel: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}

/**
 * Apple-inspired animated segmented control with pointer-tracking Liquid Glass selection lens.
 * Supports click, keyboard activation, and horizontal press-and-drag.
 */
export function GlassSegmentedControl<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  className,
}: GlassSegmentedControlProps<T>) {
  const { reducedTransparency } = useMotion();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const itemRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const [rects, setRects] = React.useState<SelectionItemRect[]>([]);
  const [previewKey, setPreviewKey] = React.useState<string | null>(null);

  const measureAll = React.useCallback(() => {
    const next: SelectionItemRect[] = [];
    for (const opt of options) {
      const el = itemRefs.current[opt.value];
      if (el) {
        next.push({
          key: opt.value,
          start: el.offsetLeft,
          size: el.offsetWidth,
        });
      }
    }
    setRects(next);
  }, [options]);

  React.useLayoutEffect(() => {
    measureAll();
  }, [measureAll]);

  React.useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !containerRef.current) return;
    const ro = new ResizeObserver(() => measureAll());
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [measureAll]);

  const effectiveKey = previewKey ?? value;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'relative inline-flex items-center rounded-full border border-[var(--border-default)] p-1',
        reducedTransparency
          ? 'bg-[var(--bg-subtle)]'
          : 'bg-[var(--bg-subtle)]/85 backdrop-blur-md',
        className,
      )}
    >
      <LiquidGlassSelectionIndicator
        orientation="horizontal"
        activeKey={value}
        items={rects}
        containerRef={containerRef}
        onPreviewChange={setPreviewKey}
        onCommitSelect={(key) => onChange(key as T)}
      >
        <div ref={containerRef} className="relative inline-flex items-center">
          {options.map((opt) => {
            const isActive = opt.value === value;
            const isHighlighted = opt.value === effectiveKey;
            return (
              <button
                key={opt.value}
                ref={(el) => {
                  itemRefs.current[opt.value] = el;
                }}
                type="button"
                onClick={() => onChange(opt.value)}
                aria-pressed={isActive}
                className={cn(
                  'relative z-10 min-h-[36px] rounded-full px-3.5 py-1 text-[13px] transition-colors cursor-pointer whitespace-nowrap',
                  isActive || isHighlighted
                    ? 'font-semibold text-[var(--text-primary)]'
                    : 'font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </LiquidGlassSelectionIndicator>
    </div>
  );
}
