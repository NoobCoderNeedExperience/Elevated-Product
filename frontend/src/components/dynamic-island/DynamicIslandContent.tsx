import { animated, useTransition } from '@react-spring/web';
import { useMotion } from '@/components/motion/motion-context';
import { CompactIsland } from './CompactIsland';
import { ExpandedIsland } from './ExpandedIsland';
import type { IslandActivity, IslandPresentation } from './island.types';

export function DynamicIslandContent({
  presentation,
  primary,
  secondary,
  tankId,
  onCollapse,
  onNavigate,
}: {
  presentation: IslandPresentation;
  primary: IslandActivity | null;
  secondary: IslandActivity | null;
  tankId: string;
  onCollapse: () => void;
  onNavigate: (to: string) => void;
}) {
  const { reducedMotion, controlSpring } = useMotion();
  const viewKey = presentation === 'expanded' ? 'expanded' : presentation === 'minimal' ? 'minimal' : 'compact';

  const transitions = useTransition(viewKey, {
    from: reducedMotion ? { opacity: 1 } : { opacity: 0 },
    enter: { opacity: 1 },
    leave: { opacity: 0 },
    config: controlSpring,
    immediate: reducedMotion,
    exitBeforeEnter: false,
  });

  return (
    <div className="relative h-full w-full overflow-hidden">
      {transitions((style, mode) => (
        <animated.div
          style={style}
          className="absolute inset-0 flex items-center justify-center"
        >
          {mode === 'expanded' ? (
            <ExpandedIsland
              activity={primary}
              secondary={secondary}
              tankId={tankId}
              onCollapse={onCollapse}
              onNavigate={onNavigate}
            />
          ) : (
            <CompactIsland activity={primary} minimal={mode === 'minimal'} />
          )}
        </animated.div>
      ))}
    </div>
  );
}
