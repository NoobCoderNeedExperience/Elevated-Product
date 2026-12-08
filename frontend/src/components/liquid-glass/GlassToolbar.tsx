import { animated, useSpring } from '@react-spring/web';
import * as React from 'react';
import { useMotion } from '@/components/motion/motion-context';
import { MOTION_SPRINGS } from '@/components/motion/MotionTokens';
import { useGlassCapabilities } from '@/hooks/useGlassCapabilities';
import type { ToolbarPresentation } from '@/hooks/useScrollToolbarState';
import { cn } from '@/lib/cn';

interface GlassToolbarProps {
  left: React.ReactNode;
  center: React.ReactNode;
  right: React.ReactNode;
  collapsedContent: React.ReactNode;
  toolbarPresentation: ToolbarPresentation;
  isIslandExpanded: boolean;
  className?: string;
}

/**
 * Single continuous morphing navigation surface:
 * - Expanded: full-width Liquid Glass toolbar (tank selector | Dynamic Island | ESP32 status).
 * - Collapsed (on scroll down): contracts horizontally & vertically into a unified Dynamic Island capsule.
 * Reserves a constant sticky slot height so morphing never causes layout jump or obscures headings.
 */
export function GlassToolbar({
  left,
  center,
  right,
  collapsedContent,
  toolbarPresentation,
  isIslandExpanded,
  className,
}: GlassToolbarProps) {
  const { reducedMotion, reducedTransparency } = useMotion();
  const { activeTier } = useGlassCapabilities(false);
  const isCollapsed =
    (toolbarPresentation === 'collapsed' || toolbarPresentation === 'collapsing') &&
    !isIslandExpanded;

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [slotWidth, setSlotWidth] = React.useState<number>(1120);

  React.useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setSlotWidth(w);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const collapsedWidth = Math.min(Math.max(280, slotWidth - 16), 400);
  const targetWidth = isCollapsed ? collapsedWidth : slotWidth;

  const morphSpring = useSpring({
    width: targetWidth,
    height: isCollapsed ? 46 : 64,
    borderRadius: isCollapsed ? 23 : 22,
    sideOpacity: isCollapsed ? 0 : 1,
    sideShift: isCollapsed ? 28 : 0,
    collapsedOpacity: isCollapsed ? 1 : 0,
    config: reducedMotion ? MOTION_SPRINGS.instant : MOTION_SPRINGS.toolbar,
    immediate: reducedMotion,
  });

  const isOpaque = activeTier === 'opaque' || reducedTransparency;

  return (
    <header
      data-testid="adaptive-toolbar"
      data-toolbar-presentation={toolbarPresentation}
      className={cn(
        'sticky top-0 z-30 h-[76px] px-3 pt-2 lg:px-6 lg:pt-3 pointer-events-none',
        className,
      )}
    >
      <div
        ref={containerRef}
        className="mx-auto flex h-full max-w-[1200px] items-start justify-center"
      >
        <animated.div
          style={{
            width: morphSpring.width,
            height: morphSpring.height,
            borderRadius: morphSpring.borderRadius,
            boxShadow: isCollapsed ? 'var(--island-shadow)' : 'var(--glass-highlight), var(--glass-shadow)',
          }}
          className={cn(
            'pointer-events-auto relative flex items-center justify-between px-3.5 sm:px-4 transition-colors duration-200',
            isCollapsed
              ? 'bg-[var(--island-bg)] text-[var(--island-text)] border border-[var(--island-border)]'
              : isOpaque
                ? 'bg-[var(--glass-bg-opaque)] text-[var(--text-primary)] border border-[var(--border-default)]'
                : 'glass-surface--regular text-[var(--text-primary)] border border-[var(--glass-border)]',
          )}
        >
          {/* Left slot (tank selector) — translates inward toward center when collapsing */}
          <animated.div
            style={{
              opacity: morphSpring.sideOpacity,
              transform: morphSpring.sideShift.to((s) => `translate3d(${s}px, 0, 0)`),
            }}
            className={cn(
              'flex min-w-0 items-center gap-2.5',
              isCollapsed && 'pointer-events-none',
            )}
          >
            {left}
          </animated.div>

          {/* Center Dynamic Island (visible in expanded toolbar on md+) */}
          <animated.div
            style={{ opacity: morphSpring.sideOpacity }}
            className={cn(
              'hidden md:flex shrink-0 items-center justify-center',
              isCollapsed && 'pointer-events-none',
            )}
          >
            {center}
          </animated.div>

          {/* Right slot (ESP32 connectivity) — translates inward toward center when collapsing */}
          <animated.div
            style={{
              opacity: morphSpring.sideOpacity,
              transform: morphSpring.sideShift.to((s) => `translate3d(-${s}px, 0, 0)`),
            }}
            className={cn(
              'flex shrink-0 items-center gap-2.5',
              isCollapsed && 'pointer-events-none',
            )}
          >
            {right}
          </animated.div>

          {/* Unified Collapsed Island Layer (merges tank + connectivity + activity without nested pills) */}
          <animated.div
            style={{ opacity: morphSpring.collapsedOpacity }}
            className={cn(
              'absolute inset-0 flex items-center justify-center',
              !isCollapsed && 'pointer-events-none',
            )}
          >
            {collapsedContent}
          </animated.div>
        </animated.div>
      </div>
    </header>
  );
}
