import * as React from 'react';

export type ToolbarPresentation = 'expanded' | 'collapsing' | 'collapsed' | 'expanding';

export interface ScrollToolbarOptions {
  /** ScrollY threshold within which toolbar is always expanded. Default: 16 */
  topExpandedThreshold?: number;
  /** Downward accumulated scroll distance to trigger collapse. Default: 40 */
  collapseDistance?: number;
  /** Upward accumulated scroll distance to trigger expand. Default: 32 */
  expandDistance?: number;
  /** Minimum per-event delta to ignore trackpad micro-jitter. Default: 3 */
  deadZone?: number;
}

/**
 * Hysteresis-driven scroll state machine for the morphing toolbar -> Dynamic Island.
 * Uses requestAnimationFrame and updates React state only on actual state transitions.
 */
export function useScrollToolbarState(options: ScrollToolbarOptions = {}): {
  presentation: ToolbarPresentation;
  isCollapsed: boolean;
} {
  const {
    topExpandedThreshold = 16,
    collapseDistance = 40,
    expandDistance = 32,
    deadZone = 3,
  } = options;

  const [presentation, setPresentation] = React.useState<ToolbarPresentation>('expanded');
  const stateRef = React.useRef<ToolbarPresentation>('expanded');
  const lastYRef = React.useRef<number>(0);
  const downAccRef = React.useRef<number>(0);
  const upAccRef = React.useRef<number>(0);
  const rafRef = React.useRef<number | null>(null);
  const settleTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    lastYRef.current = window.scrollY || document.documentElement.scrollTop || 0;

    const commitState = (next: ToolbarPresentation) => {
      if (stateRef.current === next) return;
      stateRef.current = next;
      setPresentation(next);

      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }

      if (next === 'collapsing') {
        settleTimerRef.current = window.setTimeout(() => {
          if (stateRef.current === 'collapsing') {
            stateRef.current = 'collapsed';
            setPresentation('collapsed');
          }
        }, 260);
      } else if (next === 'expanding') {
        settleTimerRef.current = window.setTimeout(() => {
          if (stateRef.current === 'expanding') {
            stateRef.current = 'expanded';
            setPresentation('expanded');
          }
        }, 260);
      }
    };

    const evaluateScroll = () => {
      rafRef.current = null;
      const currentY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
      const delta = currentY - lastYRef.current;
      lastYRef.current = currentY;

      if (currentY <= topExpandedThreshold) {
        downAccRef.current = 0;
        upAccRef.current = 0;
        if (stateRef.current === 'collapsed' || stateRef.current === 'collapsing') {
          commitState('expanding');
        } else if (stateRef.current !== 'expanded') {
          commitState('expanded');
        }
        return;
      }

      if (Math.abs(delta) <= deadZone) {
        return;
      }

      if (delta > 0) {
        upAccRef.current = 0;
        downAccRef.current += delta;
        if (
          downAccRef.current >= collapseDistance &&
          (stateRef.current === 'expanded' || stateRef.current === 'expanding')
        ) {
          downAccRef.current = 0;
          commitState('collapsing');
        }
      } else {
        downAccRef.current = 0;
        upAccRef.current += Math.abs(delta);
        if (
          upAccRef.current >= expandDistance &&
          (stateRef.current === 'collapsed' || stateRef.current === 'collapsing')
        ) {
          upAccRef.current = 0;
          commitState('expanding');
        }
      }
    };

    const onScroll = () => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(evaluateScroll);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    };
  }, [topExpandedThreshold, collapseDistance, expandDistance, deadZone]);

  const isCollapsed = presentation === 'collapsed' || presentation === 'collapsing';
  return { presentation, isCollapsed };
}
