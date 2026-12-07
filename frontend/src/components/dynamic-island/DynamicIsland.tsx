import { animated, useSpring } from '@react-spring/web';
import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelectedTank } from '@/app/providers/selected-tank-context';
import { useMotion } from '@/components/motion/motion-context';
import { useDynamicIsland } from '@/hooks/useDynamicIsland';
import { cn } from '@/lib/cn';
import { IslandActivityIcon } from './CompactIsland';
import { DynamicIslandContent } from './DynamicIslandContent';
import { getIslandDimensions, getIslandSpringConfig } from './island-motion';

export function DynamicIsland({ className }: { className?: string }) {
  const {
    primary,
    secondary,
    presentation,
    isExpanded,
    expand,
    collapse,
    toggleExpanded,
  } = useDynamicIsland();
  const { selectedTankId } = useSelectedTank();
  const { islandSpring, reducedMotion, reducedTransparency } = useMotion();
  const navigate = useNavigate();

  const [isNarrow, setIsNarrow] = React.useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 480 : false,
  );

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsNarrow(window.innerWidth < 480);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Escape key collapses expanded island
  React.useEffect(() => {
    if (!isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        collapse();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded, collapse]);

  const effectiveMode =
    presentation === 'split' && isNarrow ? 'compact' : presentation;
  const dims = getIslandDimensions(effectiveMode, isNarrow);
  const springConfig = getIslandSpringConfig(islandSpring, reducedMotion);

  const shapeSpring = useSpring({
    width: dims.width,
    height: dims.height,
    borderRadius: dims.borderRadius,
    config: springConfig,
    immediate: reducedMotion,
  });

  const showSplitBubble = effectiveMode === 'split' && secondary !== null && !isExpanded;
  const splitBubbleSpring = useSpring({
    opacity: showSplitBubble ? 1 : 0,
    scale: showSplitBubble ? 1 : 0.65,
    x: showSplitBubble ? 0 : -14,
    config: springConfig,
    immediate: reducedMotion,
  });

  const handleNavigate = React.useCallback(
    (to: string) => {
      collapse();
      navigate(to);
    },
    [collapse, navigate],
  );

  // Build accessible live announcement only for meaningful non-routine events
  const liveAnnouncement = primary && primary.priority >= 60 ? primary.title : '';

  return (
    <div
      data-testid="global-dynamic-island"
      data-presentation={effectiveMode}
      className={cn(
        'relative z-40 flex h-[46px] min-w-[220px] items-center justify-center select-none',
        className,
      )}
    >
      {/* Screen-reader live region for meaningful state changes (never spams 15s routine polls) */}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </span>

      <div
        className={cn(
          'flex items-start gap-2',
          isExpanded && 'absolute top-0 left-1/2 -translate-x-1/2 z-50',
        )}
      >
        {/* Main Dynamic Island Capsule */}
        <animated.div
          role={isExpanded ? 'region' : 'button'}
          tabIndex={isExpanded ? undefined : 0}
          aria-label={
            isExpanded
              ? 'Dynamic Island đang mở rộng'
              : `Dynamic Island: ${primary?.title ?? 'Trạng thái bể cá'}. Nhấn để mở rộng.`
          }
          aria-expanded={isExpanded}
          onClick={isExpanded ? undefined : toggleExpanded}
          onKeyDown={
            isExpanded
              ? undefined
              : (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleExpanded();
                  }
                }
          }
          style={{
            width: shapeSpring.width,
            height: shapeSpring.height,
            borderRadius: shapeSpring.borderRadius,
            boxShadow: 'var(--island-shadow)',
          }}
          className={cn(
            'relative overflow-hidden border text-[var(--island-text)] transition-colors',
            !isExpanded && 'cursor-pointer',
            isExpanded && !reducedTransparency
              ? 'bg-[var(--island-bg-expanded)] backdrop-blur-2xl border-[var(--island-keyline)]'
              : 'bg-[var(--island-bg)] border-[var(--island-border)]',
          )}
        >
          <DynamicIslandContent
            presentation={effectiveMode}
            primary={primary}
            secondary={secondary}
            tankId={selectedTankId}
            onCollapse={collapse}
            onNavigate={handleNavigate}
          />
        </animated.div>

        {/* Split Mode Secondary Bubble */}
        {showSplitBubble && secondary && (
          <animated.button
            type="button"
            data-testid="dynamic-island-split-bubble"
            onClick={expand}
            aria-label={`Hoạt động phụ: ${secondary.title}. Nhấn để mở rộng.`}
            style={{
              opacity: splitBubbleSpring.opacity,
              transform: splitBubbleSpring.scale.to(
                (s) => `translate3d(${splitBubbleSpring.x.get()}px, 0, 0) scale(${s})`,
              ),
              boxShadow: 'var(--island-shadow)',
            }}
            className="flex h-[46px] items-center gap-1.5 rounded-full border border-[var(--island-border)] bg-[#0B0F17] px-3 text-xs font-medium text-[#F8FAFC] hover:border-[var(--island-keyline)] cursor-pointer"
          >
            <IslandActivityIcon activity={secondary} className="h-4 w-4" />
            <span className="hidden xl:inline max-w-[110px] truncate">{secondary.title}</span>
          </animated.button>
        )}
      </div>
    </div>
  );
}
