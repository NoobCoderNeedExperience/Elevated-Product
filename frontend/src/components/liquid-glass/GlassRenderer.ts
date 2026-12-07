import type { GlassTuningParams } from '@/components/motion/motion-context';

export type GlassVariant = 'regular' | 'clear' | 'dark';
export type GlassIntensity = 'subtle' | 'standard' | 'enhanced';
export type GlassShape = 'capsule' | 'superellipse' | 'rounded';

export interface GlassRenderConfig {
  variant: GlassVariant;
  intensity: GlassIntensity;
  shape: GlassShape;
  theme: 'light' | 'dark';
  tuning: GlassTuningParams;
  reducedMotion: boolean;
}

export interface GlassRenderer {
  readonly tier: 'opaque' | 'css' | 'webgl2' | 'webgpu';
  mount(canvas: HTMLCanvasElement, config: GlassRenderConfig): boolean;
  update(config: GlassRenderConfig): void;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}
