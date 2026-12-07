import * as React from 'react';
import { useMotion } from '@/components/motion/motion-context';
import { useGlassCapabilities } from '@/hooks/useGlassCapabilities';
import { cn } from '@/lib/cn';
import { getCssGlassClasses } from './CssGlassRenderer';
import type { GlassIntensity, GlassRenderer, GlassShape, GlassVariant } from './GlassRenderer';

export interface GlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: GlassVariant;
  intensity?: GlassIntensity;
  shape?: GlassShape;
  interactive?: boolean;
  /** Enable lazy-loaded WebGL2 optical refraction layer when supported. */
  optical?: boolean;
  children: React.ReactNode;
}

export function GlassSurface({
  variant = 'regular',
  intensity = 'standard',
  shape = 'rounded',
  interactive = false,
  optical = false,
  className,
  children,
  style,
  ...props
}: GlassSurfaceProps) {
  const { resolvedTheme, reducedMotion, glassTuning } = useMotion();
  const { activeTier, markGpuFailed } = useGlassCapabilities(optical);

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const rendererRef = React.useRef<GlassRenderer | null>(null);
  const latestConfigRef = React.useRef({
    variant,
    intensity,
    shape,
    theme: resolvedTheme,
    tuning: glassTuning,
    reducedMotion,
  });
  latestConfigRef.current = {
    variant,
    intensity,
    shape,
    theme: resolvedTheme,
    tuning: glassTuning,
    reducedMotion,
  };

  const useGpuCanvas =
    optical && (activeTier === 'webgl2' || activeTier === 'webgpu');

  React.useEffect(() => {
    if (!useGpuCanvas || !canvasRef.current || !containerRef.current) {
      return;
    }

    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;

    void import('./WebGLGlassRenderer').then(({ WebGLGlassRenderer }) => {
      if (disposed || !canvasRef.current || !containerRef.current) return;

      const renderer = new WebGLGlassRenderer(() => {
        markGpuFailed();
      });

      const ok = renderer.mount(canvasRef.current, latestConfigRef.current);

      if (!ok) {
        renderer.dispose();
        markGpuFailed();
        return;
      }

      rendererRef.current = renderer;
      const rect = containerRef.current.getBoundingClientRect();
      renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (entry && rendererRef.current) {
            rendererRef.current.resize(
              entry.contentRect.width,
              entry.contentRect.height,
              window.devicePixelRatio || 1,
            );
          }
        });
        resizeObserver.observe(containerRef.current);
      }
    });

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, [useGpuCanvas, markGpuFailed]);

  React.useEffect(() => {
    if (!rendererRef.current) return;
    rendererRef.current.update({
      variant,
      intensity,
      shape,
      theme: resolvedTheme,
      tuning: glassTuning,
      reducedMotion,
    });
  }, [variant, intensity, shape, resolvedTheme, glassTuning, reducedMotion]);

  const cssClasses = getCssGlassClasses({
    variant,
    shape,
    tier: activeTier,
    intensity,
    className: cn(
      interactive && 'transition-transform duration-150 active:scale-[0.985]',
      className,
    ),
  });

  return (
    <div
      ref={containerRef}
      data-glass-tier={activeTier}
      data-glass-variant={variant}
      className={cssClasses}
      style={style}
      {...props}
    >
      {useGpuCanvas && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 h-full w-full rounded-[inherit]"
        />
      )}
      {children}
    </div>
  );
}
