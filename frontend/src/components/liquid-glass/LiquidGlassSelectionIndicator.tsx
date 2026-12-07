import { animated, useSpring } from '@react-spring/web';
import * as React from 'react';
import { useMotion } from '@/components/motion/motion-context';
import { MOTION_SPRINGS } from '@/components/motion/MotionTokens';
import { cn } from '@/lib/cn';

export interface SelectionItemRect {
  key: string;
  start: number;
  size: number;
  disabled?: boolean;
}

export interface LiquidGlassSelectionIndicatorProps {
  orientation: 'horizontal' | 'vertical';
  activeKey: string | null;
  items: SelectionItemRect[];
  containerRef: React.RefObject<HTMLElement | null>;
  onCommitSelect: (key: string) => void;
  onPreviewChange?: (key: string | null) => void;
  lensClassName?: string;
  children: React.ReactNode;
}

const DRAG_THRESHOLD_PX = 4;

/**
 * Reusable pointer-tracking Liquid Glass selection lens.
 * Supports continuous Pointer Events dragging along X (horizontal) or Y (vertical),
 * lifts visually on press, snaps to the nearest enabled item on release,
 * and restores the original selection on cancel / Escape / lostpointercapture.
 */
export function LiquidGlassSelectionIndicator({
  orientation,
  activeKey,
  items,
  containerRef,
  onCommitSelect,
  onPreviewChange,
  lensClassName,
  children,
}: LiquidGlassSelectionIndicatorProps) {
  const { reducedMotion, reducedTransparency } = useMotion();
  const isHorizontal = orientation === 'horizontal';

  const [isDragging, setIsDragging] = React.useState(false);
  const [isPressed, setIsPressed] = React.useState(false);

  const dragStateRef = React.useRef<{
    pointerId: number | null;
    startCoord: number;
    pointerOffsetInLens: number;
    currentPos: number;
    currentSize: number;
    dragging: boolean;
    containerSpan: number;
    previewKey: string | null;
  }>({
    pointerId: null,
    startCoord: 0,
    pointerOffsetInLens: 0,
    currentPos: 0,
    currentSize: 0,
    dragging: false,
    containerSpan: 0,
    previewKey: null,
  });

  const activeItem = React.useMemo(
    () => items.find((i) => i.key === activeKey) ?? null,
    [items, activeKey],
  );

  const [spring, api] = useSpring(() => ({
    pos: activeItem?.start ?? 0,
    size: activeItem?.size ?? 0,
    scale: 1,
    opacity: activeItem ? 1 : 0,
    config: reducedMotion ? MOTION_SPRINGS.instant : MOTION_SPRINGS.selection,
  }));

  // Snap lens to activeItem whenever activeKey or measured rects change (when not dragging)
  React.useLayoutEffect(() => {
    if (dragStateRef.current.dragging) return;
    if (!activeItem || activeItem.size <= 0) {
      api.start({ opacity: 0, immediate: true });
      return;
    }
    api.start({
      pos: activeItem.start,
      size: activeItem.size,
      scale: 1,
      opacity: 1,
      config: reducedMotion ? MOTION_SPRINGS.instant : MOTION_SPRINGS.selection,
      immediate: reducedMotion,
    });
  }, [activeItem, api, reducedMotion]);

  const cancelDrag = React.useCallback(() => {
    const ds = dragStateRef.current;
    if (!ds.dragging && ds.pointerId === null) return;
    ds.pointerId = null;
    ds.dragging = false;
    ds.previewKey = null;
    setIsDragging(false);
    setIsPressed(false);
    onPreviewChange?.(null);

    if (activeItem) {
      api.start({
        pos: activeItem.start,
        size: activeItem.size,
        scale: 1,
        opacity: 1,
        config: reducedMotion ? MOTION_SPRINGS.instant : MOTION_SPRINGS.selection,
        immediate: reducedMotion,
      });
    }
  }, [activeItem, api, onPreviewChange, reducedMotion]);

  // Escape cancels active drag without navigating
  React.useEffect(() => {
    if (!isDragging && !isPressed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelDrag();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDragging, isPressed, cancelDrag]);

  const findNearestItem = (lensCenter: number): SelectionItemRect | null => {
    let best: SelectionItemRect | null = null;
    let bestDist = Infinity;
    for (const item of items) {
      if (item.disabled || item.size <= 0) continue;
      const center = item.start + item.size / 2;
      const dist = Math.abs(center - lensCenter);
      if (dist < bestDist) {
        bestDist = dist;
        best = item;
      }
    }
    return best;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const container = containerRef.current;
    if (!container || items.length === 0) return;

    const rect = container.getBoundingClientRect();
    const coord = isHorizontal ? e.clientX - rect.left : e.clientY - rect.top;
    const containerSpan = isHorizontal ? rect.width : rect.height;

    const currentStart = activeItem ? activeItem.start : Math.max(0, coord - 24);
    const currentSize = activeItem ? activeItem.size : items[0]?.size ?? 44;

    const ds = dragStateRef.current;
    const pid = e.pointerId ?? 1;
    ds.pointerId = pid;
    ds.startCoord = coord;
    ds.pointerOffsetInLens = Math.max(8, Math.min(currentSize - 8, coord - currentStart));
    ds.currentPos = currentStart;
    ds.currentSize = currentSize;
    ds.dragging = false;
    ds.containerSpan = containerSpan;
    ds.previewKey = activeKey;

    setIsPressed(true);

    if (!reducedMotion) {
      api.start({
        scale: 1.03,
        config: MOTION_SPRINGS.selectionDrag,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    const pid = e.pointerId ?? 1;
    if (ds.pointerId === null || ds.pointerId !== pid) return;
    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const coord = isHorizontal ? e.clientX - rect.left : e.clientY - rect.top;
    const moved = Math.abs(coord - ds.startCoord);

    if (!ds.dragging && moved < DRAG_THRESHOLD_PX) {
      return;
    }

    if (!ds.dragging) {
      ds.dragging = true;
      setIsDragging(true);
      try {
        e.currentTarget.setPointerCapture(pid);
      } catch {
        // ignore if synthetic event in unit tests lacks capture
      }
    }

    const maxPos = Math.max(0, ds.containerSpan - ds.currentSize);
    const clampedPos = Math.max(0, Math.min(maxPos, coord - ds.pointerOffsetInLens));
    ds.currentPos = clampedPos;

    const nearest = findNearestItem(clampedPos + ds.currentSize / 2);
    const targetSize = nearest ? nearest.size : ds.currentSize;
    if (nearest && nearest.key !== ds.previewKey) {
      ds.previewKey = nearest.key;
      onPreviewChange?.(nearest.key);
    }

    api.start({
      pos: clampedPos,
      size: targetSize,
      scale: reducedMotion ? 1 : 1.045,
      opacity: 1,
      config: reducedMotion ? MOTION_SPRINGS.instant : MOTION_SPRINGS.selectionDrag,
      immediate: reducedMotion,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    const pid = e.pointerId ?? 1;
    if (ds.pointerId === null || ds.pointerId !== pid) return;

    const wasDragging = ds.dragging;
    const finalCenter = ds.currentPos + ds.currentSize / 2;
    ds.pointerId = null;
    ds.dragging = false;
    ds.previewKey = null;
    setIsDragging(false);
    setIsPressed(false);
    onPreviewChange?.(null);

    try {
      if (e.currentTarget.hasPointerCapture(pid)) {
        e.currentTarget.releasePointerCapture(pid);
      }
    } catch {
      // ignore
    }

    if (wasDragging) {
      const target = findNearestItem(finalCenter) ?? activeItem;
      if (target) {
        api.start({
          pos: target.start,
          size: target.size,
          scale: 1,
          opacity: 1,
          config: reducedMotion ? MOTION_SPRINGS.instant : MOTION_SPRINGS.selection,
          immediate: reducedMotion,
        });
        if (target.key !== activeKey) {
          onCommitSelect(target.key);
        }
      }
    } else if (activeItem) {
      api.start({
        scale: 1,
        config: reducedMotion ? MOTION_SPRINGS.instant : MOTION_SPRINGS.selection,
        immediate: reducedMotion,
      });
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const pid = e.pointerId ?? 1;
    if (dragStateRef.current.pointerId === pid) {
      cancelDrag();
    }
  };

  // Prevent accidental click navigation right after a drag gesture completes
  const suppressClickIfDragged = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isDragging) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <div
      data-glass-selection-container=""
      data-dragging={isDragging ? 'true' : 'false'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
      onClickCapture={suppressClickIfDragged}
      onDragStart={(e) => e.preventDefault()}
      style={{ touchAction: isHorizontal ? 'pan-y' : 'pan-x' }}
      className="relative select-none"
    >
      {items.length > 0 && (
        <animated.div
          data-testid="liquid-glass-selection-lens"
          data-lifted={isPressed || isDragging ? 'true' : 'false'}
          aria-hidden="true"
          style={
            isHorizontal
              ? {
                  transform: spring.pos.to(
                    (p) => `translate3d(${p}px, 0, 0) scale(${spring.scale.get()})`,
                  ),
                  width: spring.size,
                  opacity: spring.opacity,
                  backgroundColor: reducedTransparency
                    ? 'var(--bg-elevated)'
                    : isPressed || isDragging
                      ? 'var(--lens-bg-lifted)'
                      : 'var(--lens-bg)',
                  boxShadow:
                    isPressed || isDragging
                      ? 'var(--lens-highlight), var(--lens-shadow-lifted)'
                      : 'var(--lens-highlight), var(--lens-shadow)',
                }
              : {
                  transform: spring.pos.to(
                    (p) => `translate3d(0, ${p}px, 0) scale(${spring.scale.get()})`,
                  ),
                  height: spring.size,
                  opacity: spring.opacity,
                  backgroundColor: reducedTransparency
                    ? 'var(--bg-elevated)'
                    : isPressed || isDragging
                      ? 'var(--lens-bg-lifted)'
                      : 'var(--lens-bg)',
                  boxShadow:
                    isPressed || isDragging
                      ? 'var(--lens-highlight), var(--lens-shadow-lifted)'
                      : 'var(--lens-highlight), var(--lens-shadow)',
                }
          }
          className={cn(
            'pointer-events-none absolute border border-[var(--lens-border)] transition-colors duration-150',
            !reducedTransparency && 'backdrop-blur-md',
            isHorizontal ? 'inset-y-0 left-0 rounded-full' : 'inset-x-0 top-0 rounded-[14px]',
            lensClassName,
          )}
        />
      )}
      {children}
    </div>
  );
}
