import * as React from 'react';
import { MOTION_SPRINGS, type SpringPreset } from './MotionTokens';
import type { AppearanceMode, MotionPreferences } from './useMotionPreferences';

export interface GlassTuningParams {
  blurRadius: number;
  refractionStrength: number;
  fresnelIntensity: number;
  dispersionStrength: number;
  edgeHighlight: number;
}

export const DEFAULT_GLASS_TUNING: GlassTuningParams = {
  blurRadius: 24,
  refractionStrength: 0.35,
  fresnelIntensity: 0.45,
  dispersionStrength: 0.25,
  edgeHighlight: 0.55,
};

export interface MotionContextValue {
  preferences: MotionPreferences;
  reducedMotion: boolean;
  reducedTransparency: boolean;
  resolvedTheme: 'light' | 'dark';
  appearance: AppearanceMode;
  setAppearance: (mode: AppearanceMode) => void;
  islandSpring: SpringPreset;
  controlSpring: SpringPreset;
  gentleSpring: SpringPreset;
  // Dev-only / testing overrides
  setReducedMotionOverride: (value: boolean | null) => void;
  setReducedTransparencyOverride: (value: boolean | null) => void;
  setSpringOverride: (preset: Partial<SpringPreset> | null) => void;
  glassTuning: GlassTuningParams;
  setGlassTuning: (next: Partial<GlassTuningParams>) => void;
  tierOverride: 'auto' | 'opaque' | 'css' | 'webgl2' | 'webgpu';
  setTierOverride: (tier: 'auto' | 'opaque' | 'css' | 'webgl2' | 'webgpu') => void;
}

export const MotionContext = React.createContext<MotionContextValue | null>(null);

const FALLBACK_MOTION_CONTEXT: MotionContextValue = {
  preferences: {
    prefersReducedMotion: false,
    prefersReducedTransparency: false,
    prefersHighContrast: false,
    prefersDarkColorScheme: false,
    forcedColors: false,
  },
  reducedMotion: false,
  reducedTransparency: false,
  resolvedTheme: 'light',
  appearance: 'system',
  setAppearance: () => {},
  islandSpring: MOTION_SPRINGS.island,
  controlSpring: MOTION_SPRINGS.control,
  gentleSpring: MOTION_SPRINGS.gentle,
  setReducedMotionOverride: () => {},
  setReducedTransparencyOverride: () => {},
  setSpringOverride: () => {},
  glassTuning: DEFAULT_GLASS_TUNING,
  setGlassTuning: () => {},
  tierOverride: 'auto',
  setTierOverride: () => {},
};

export function useMotion(): MotionContextValue {
  const ctx = React.useContext(MotionContext);
  return ctx ?? FALLBACK_MOTION_CONTEXT;
}
