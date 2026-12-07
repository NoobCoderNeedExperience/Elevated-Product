import type { SpringPreset } from '@/components/motion/MotionTokens';
import type { IslandPresentation } from './island.types';

export interface IslandDimensions {
  width: number;
  height: number;
  borderRadius: number;
}

export function getIslandDimensions(
  mode: IslandPresentation,
  isNarrowViewport: boolean,
): IslandDimensions {
  switch (mode) {
    case 'minimal':
      return {
        width: isNarrowViewport ? 144 : 164,
        height: 38,
        borderRadius: 19,
      };
    case 'compact':
      return {
        width: isNarrowViewport ? 228 : 264,
        height: 46,
        borderRadius: 23,
      };
    case 'split':
      return {
        width: isNarrowViewport ? 248 : 268,
        height: 46,
        borderRadius: 23,
      };
    case 'expanded':
      return {
        width: isNarrowViewport ? 312 : 388,
        height: 156,
        borderRadius: 28,
      };
  }
}

export function getIslandSpringConfig(
  base: SpringPreset,
  reducedMotion: boolean,
): SpringPreset {
  if (reducedMotion) {
    return { mass: 0.1, tension: 900, friction: 80, clamp: true };
  }
  return base;
}
