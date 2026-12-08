import { Globals } from '@react-spring/web';
import * as React from 'react';
import { DEFAULT_GLASS_TUNING, MotionContext, type GlassTuningParams, type MotionContextValue } from './motion-context';
import { MOTION_SPRINGS, type SpringPreset } from './MotionTokens';
import { useSystemMotionPreferences, type AppearanceMode } from './useMotionPreferences';

export function MotionProvider({ children }: { children: React.ReactNode }) {
  const systemPrefs = useSystemMotionPreferences();
  const [appearance, setAppearance] = React.useState<AppearanceMode>('system');
  const [reducedMotionOverride, setReducedMotionOverride] = React.useState<boolean | null>(null);
  const [reducedTransparencyOverride, setReducedTransparencyOverride] = React.useState<boolean | null>(null);
  const [springOverride, setSpringOverride] = React.useState<Partial<SpringPreset> | null>(null);
  const [glassTuning, setGlassTuningState] = React.useState<GlassTuningParams>(DEFAULT_GLASS_TUNING);
  const [tierOverride, setTierOverride] = React.useState<'auto' | 'opaque' | 'css' | 'webgl2' | 'webgpu'>('auto');

  const reducedMotion = reducedMotionOverride ?? systemPrefs.prefersReducedMotion;
  const reducedTransparency =
    reducedTransparencyOverride ??
    (systemPrefs.prefersReducedTransparency || systemPrefs.forcedColors);

  const resolvedTheme: 'light' | 'dark' =
    appearance === 'system'
      ? systemPrefs.prefersDarkColorScheme
        ? 'dark'
        : 'light'
      : appearance;

  // Synchronize @react-spring/web global skipAnimation and root data attributes
  React.useEffect(() => {
    Globals.assign({ skipAnimation: reducedMotion });
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.dataset.theme = resolvedTheme;
      if (reducedMotion) {
        root.dataset.reducedMotion = 'true';
      } else {
        delete root.dataset.reducedMotion;
      }
      if (reducedTransparency) {
        root.dataset.reducedTransparency = 'true';
      } else {
        delete root.dataset.reducedTransparency;
      }
    }
  }, [reducedMotion, reducedTransparency, resolvedTheme]);

  const setGlassTuning = React.useCallback((next: Partial<GlassTuningParams>) => {
    setGlassTuningState((prev) => ({ ...prev, ...next }));
  }, []);

  const islandSpring = React.useMemo<SpringPreset>(() => {
    if (reducedMotion) return MOTION_SPRINGS.instant;
    return springOverride ? { ...MOTION_SPRINGS.island, ...springOverride } : MOTION_SPRINGS.island;
  }, [reducedMotion, springOverride]);

  const controlSpring = React.useMemo<SpringPreset>(() => {
    if (reducedMotion) return MOTION_SPRINGS.instant;
    return MOTION_SPRINGS.control;
  }, [reducedMotion]);

  const gentleSpring = React.useMemo<SpringPreset>(() => {
    if (reducedMotion) return MOTION_SPRINGS.instant;
    return MOTION_SPRINGS.gentle;
  }, [reducedMotion]);

  const value = React.useMemo<MotionContextValue>(
    () => ({
      preferences: systemPrefs,
      reducedMotion,
      reducedTransparency,
      resolvedTheme,
      appearance,
      setAppearance,
      islandSpring,
      controlSpring,
      gentleSpring,
      setReducedMotionOverride,
      setReducedTransparencyOverride,
      setSpringOverride,
      glassTuning,
      setGlassTuning,
      tierOverride,
      setTierOverride,
    }),
    [
      systemPrefs,
      reducedMotion,
      reducedTransparency,
      resolvedTheme,
      appearance,
      islandSpring,
      controlSpring,
      gentleSpring,
      glassTuning,
      setGlassTuning,
      tierOverride,
    ],
  );

  return <MotionContext.Provider value={value}>{children}</MotionContext.Provider>;
}
