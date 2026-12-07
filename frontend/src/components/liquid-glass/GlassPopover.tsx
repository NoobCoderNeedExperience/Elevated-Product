import { animated, useTransition } from '@react-spring/web';
import * as React from 'react';
import { useMotion } from '@/components/motion/motion-context';
import { cn } from '@/lib/cn';
import { GlassSurface } from './GlassSurface';

interface GlassPopoverProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Spring-animated Liquid Glass popover/sheet for secondary menus and controls.
 * Supports Escape dismissal and preserves accessible focus order.
 */
export function GlassPopover({
  open,
  onClose,
  ariaLabel,
  className,
  children,
}: GlassPopoverProps) {
  const { sheetSpring, reducedMotion } = {
    sheetSpring: useMotion().controlSpring,
    reducedMotion: useMotion().reducedMotion,
  };

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const transitions = useTransition(open, {
    from: reducedMotion ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 12, scale: 0.97 },
    enter: { opacity: 1, y: 0, scale: 1 },
    leave: reducedMotion ? { opacity: 0, y: 0, scale: 1 } : { opacity: 0, y: 8, scale: 0.97 },
    config: sheetSpring,
    immediate: reducedMotion,
  });

  return (
    <>
      {transitions((style, show) =>
        show ? (
          <animated.div
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            style={{
              opacity: style.opacity,
              transform: style.y.to(
                (y) => `translate3d(0, ${y}px, 0) scale(${style.scale.get()})`,
              ),
            }}
            className={cn('z-40', className)}
          >
            <GlassSurface
              variant="regular"
              intensity="enhanced"
              shape="superellipse"
              className="p-4"
            >
              {children}
            </GlassSurface>
          </animated.div>
        ) : null,
      )}
    </>
  );
}
