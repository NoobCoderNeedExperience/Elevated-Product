import { animated, useTransition } from '@react-spring/web';
import * as React from 'react';
import { useMotion } from './motion-context';

interface AnimatedPresenceProps {
  show: boolean;
  children: React.ReactNode;
  className?: string;
  offsetY?: number;
}

/**
 * Spring-based mount/unmount presence wrapper that respects reducedMotion.
 */
export function AnimatedPresence({
  show,
  children,
  className,
  offsetY = 6,
}: AnimatedPresenceProps) {
  const { reducedMotion, gentleSpring } = useMotion();

  const transitions = useTransition(show, {
    from: reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: offsetY },
    enter: { opacity: 1, y: 0 },
    leave: reducedMotion ? { opacity: 0, y: 0 } : { opacity: 0, y: -offsetY / 2 },
    config: gentleSpring,
    immediate: reducedMotion,
  });

  return (
    <>
      {transitions((style, item) =>
        item ? (
          <animated.div
            className={className}
            style={{
              opacity: style.opacity,
              transform: style.y.to((y) => (y === 0 ? 'none' : `translate3d(0, ${y}px, 0)`)),
            }}
          >
            {children}
          </animated.div>
        ) : null,
      )}
    </>
  );
}
