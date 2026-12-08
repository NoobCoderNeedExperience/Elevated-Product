import type { GlassIntensity, GlassShape, GlassVariant } from './GlassRenderer';
import type { GlassTier } from '@/hooks/useGlassCapabilities';
import { cn } from '@/lib/cn';

export function getCssGlassClasses({
  variant,
  shape,
  tier,
  intensity = 'standard',
  className,
}: {
  variant: GlassVariant;
  shape: GlassShape;
  tier: GlassTier;
  intensity?: GlassIntensity;
  className?: string;
}): string {
  const isOpaque = tier === 'opaque';

  return cn(
    'glass-surface',
    variant === 'dark'
      ? 'glass-surface--dark'
      : variant === 'clear'
        ? 'glass-surface--clear'
        : 'glass-surface--regular',
    isOpaque && 'glass-surface--opaque',
    shape === 'capsule'
      ? 'glass-shape-capsule'
      : shape === 'superellipse'
        ? 'glass-shape-superellipse'
        : 'glass-shape-rounded',
    intensity === 'enhanced' && !isOpaque && 'ring-1 ring-white/25',
    className,
  );
}
