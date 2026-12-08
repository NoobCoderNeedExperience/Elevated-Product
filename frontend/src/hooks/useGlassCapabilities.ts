import * as React from 'react';
import { useMotion } from '@/components/motion/motion-context';

export type GlassTier = 'opaque' | 'css' | 'webgl2' | 'webgpu';

export interface GlassCapabilities {
  supportsBackdropFilter: boolean;
  supportsWebGL2: boolean;
  supportsWebGPU: boolean;
  activeTier: GlassTier;
  gpuFailed: boolean;
  markGpuFailed: () => void;
}

function detectBackdropFilter(): boolean {
  if (typeof window === 'undefined' || typeof CSS === 'undefined' || !CSS.supports) {
    return false;
  }
  return (
    CSS.supports('backdrop-filter', 'blur(1px)') ||
    CSS.supports('-webkit-backdrop-filter', 'blur(1px)')
  );
}

function detectWebGL2(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      powerPreference: 'low-power',
    });
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function useGlassCapabilities(preferOptical = false): GlassCapabilities {
  const { reducedTransparency, tierOverride } = useMotion();
  const [gpuFailed, setGpuFailed] = React.useState(false);
  const [supportsWebGPU, setSupportsWebGPU] = React.useState(false);

  const supportsBackdropFilter = React.useMemo(() => detectBackdropFilter(), []);
  const supportsWebGL2 = React.useMemo(
    () => (preferOptical || tierOverride === 'webgl2' ? detectWebGL2() : false),
    [preferOptical, tierOverride],
  );

  React.useEffect(() => {
    let cancelled = false;
    if (typeof navigator === 'undefined' || !('gpu' in navigator)) return;
    const navGpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown | null> } }).gpu;
    if (!navGpu?.requestAdapter) return;
    navGpu
      .requestAdapter()
      .then((adapter) => {
        if (!cancelled && adapter) setSupportsWebGPU(true);
      })
      .catch(() => {
        if (!cancelled) setSupportsWebGPU(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const markGpuFailed = React.useCallback(() => {
    setGpuFailed(true);
  }, []);

  const activeTier: GlassTier = React.useMemo(() => {
    if (reducedTransparency) return 'opaque';

    if (tierOverride !== 'auto') {
      if (tierOverride === 'opaque') return 'opaque';
      if (tierOverride === 'css') return supportsBackdropFilter ? 'css' : 'opaque';
      if (tierOverride === 'webgl2') {
        return !gpuFailed && supportsWebGL2 ? 'webgl2' : supportsBackdropFilter ? 'css' : 'opaque';
      }
      if (tierOverride === 'webgpu') {
        return !gpuFailed && supportsWebGPU
          ? 'webgpu'
          : !gpuFailed && supportsWebGL2
            ? 'webgl2'
            : supportsBackdropFilter
              ? 'css'
              : 'opaque';
      }
    }

    if (preferOptical && !gpuFailed && supportsWebGL2) {
      return 'webgl2';
    }
    if (supportsBackdropFilter) return 'css';
    return 'opaque';
  }, [
    reducedTransparency,
    tierOverride,
    preferOptical,
    gpuFailed,
    supportsWebGL2,
    supportsWebGPU,
    supportsBackdropFilter,
  ]);

  return {
    supportsBackdropFilter,
    supportsWebGL2,
    supportsWebGPU,
    activeTier,
    gpuFailed,
    markGpuFailed,
  };
}
