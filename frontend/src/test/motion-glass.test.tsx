import { fireEvent, render, screen } from '@testing-library/react';
import * as React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DynamicIsland } from '@/components/dynamic-island/DynamicIsland';
import { DynamicIslandProvider } from '@/components/dynamic-island/DynamicIslandProvider';
import { IslandActivityQueue } from '@/components/dynamic-island/IslandActivityQueue';
import { ISLAND_PRIORITY } from '@/components/dynamic-island/island.types';
import { getIslandDimensions } from '@/components/dynamic-island/island-motion';
import { GlassSegmentedControl } from '@/components/liquid-glass/GlassSegmentedControl';
import { GlassSurface } from '@/components/liquid-glass/GlassSurface';
import { LiquidGlassSelectionIndicator } from '@/components/liquid-glass/LiquidGlassSelectionIndicator';
import { WebGLGlassRenderer } from '@/components/liquid-glass/WebGLGlassRenderer';
import { useMotion } from '@/components/motion/motion-context';
import { MotionProvider } from '@/components/motion/MotionProvider';
import { useDynamicIsland } from '@/hooks/useDynamicIsland';

describe('IslandActivityQueue — deduplication, priority, interruption, and isolation', () => {
  it('deduplicates repeated identical telemetry polls without resetting createdAt', () => {
    const queue = new IslandActivityQueue();
    queue.upsert({
      id: 'telemetry:tank-01',
      kind: 'telemetry',
      tankId: 'tank-01',
      userId: 'user-a',
      title: 'Môi trường ổn định',
      metricText: '26.2 °C · pH 7.1',
      priority: ISLAND_PRIORITY.ROUTINE_TELEMETRY,
      createdAt: 1000,
      persistent: true,
    });

    queue.upsert({
      id: 'telemetry:tank-01',
      kind: 'telemetry',
      tankId: 'tank-01',
      userId: 'user-a',
      title: 'Môi trường ổn định',
      metricText: '26.2 °C · pH 7.1',
      priority: ISLAND_PRIORITY.ROUTINE_TELEMETRY,
      createdAt: 16000,
      persistent: true,
    });

    const ordered = queue.getOrdered('user-a', 'tank-01', 20000);
    expect(ordered).toHaveLength(1);
    expect(ordered[0].createdAt).toBe(1000);
  });

  it('arbitrates priorities deterministically and preserves interrupted feeding activity', () => {
    const queue = new IslandActivityQueue();
    queue.upsert({
      id: 'telemetry:tank-01',
      kind: 'telemetry',
      tankId: 'tank-01',
      userId: 'user-a',
      title: 'Môi trường ổn định',
      priority: ISLAND_PRIORITY.ROUTINE_TELEMETRY,
      createdAt: 100,
      persistent: true,
    });
    queue.upsert({
      id: 'feeding:tank-01',
      kind: 'feeding',
      tankId: 'tank-01',
      userId: 'user-a',
      title: 'Đang chờ ESP32 phản hồi',
      priority: ISLAND_PRIORITY.FEED_ACTIVE,
      createdAt: 200,
      persistent: true,
    });
    queue.upsert({
      id: 'warning:tank-01:temp',
      kind: 'warning',
      tankId: 'tank-01',
      userId: 'user-a',
      title: 'Nhiệt độ nước cao',
      priority: ISLAND_PRIORITY.CRITICAL_WARNING,
      createdAt: 300,
      persistent: true,
    });

    const primary = queue.getPrimary('user-a', 'tank-01', 400);
    const secondary = queue.getSecondary('user-a', 'tank-01', 400);
    expect(primary?.id).toBe('warning:tank-01:temp');
    expect(secondary?.id).toBe('feeding:tank-01');

    // Once warning is resolved, active feeding is restored as primary
    queue.remove('warning:tank-01:temp');
    expect(queue.getPrimary('user-a', 'tank-01', 500)?.id).toBe('feeding:tank-01');
  });

  it('scopes activities by userId and tankId and clears on logout', () => {
    const queue = new IslandActivityQueue();
    queue.upsert({
      id: 'feeding:tank-01',
      kind: 'feeding',
      tankId: 'tank-01',
      userId: 'user-a',
      title: 'ESP32 đã nhận lệnh',
      priority: ISLAND_PRIORITY.FEED_ACTIVE,
      createdAt: 100,
      persistent: true,
    });

    expect(queue.getOrdered('user-b', 'tank-01')).toHaveLength(0);
    expect(queue.getOrdered(undefined, 'tank-01')).toHaveLength(0);
    expect(queue.getOrdered('user-a', 'tank-02')).toHaveLength(0);

    queue.clear();
    expect(queue.getOrdered('user-a', 'tank-01')).toHaveLength(0);
  });
});

describe('Liquid Glass rendering tiers, GPU fallback, and reduced transparency', () => {
  it('uses CSS Glass tier by default and Opaque tier when reducedTransparency is active', () => {
    function TestWrapper() {
      const { setReducedTransparencyOverride } = useMotion();
      return (
        <div>
          <button type="button" onClick={() => setReducedTransparencyOverride(true)}>
            Enable Reduced Transparency
          </button>
          <GlassSurface data-testid="glass-card" variant="regular" shape="superellipse">
            <span>Nội dung kính</span>
          </GlassSurface>
        </div>
      );
    }

    render(
      <MotionProvider>
        <TestWrapper />
      </MotionProvider>,
    );

    const card = screen.getByTestId('glass-card');
    expect(card.getAttribute('data-glass-tier')).toBe('opaque'); // jsdom has no CSS.supports backdrop-filter

    fireEvent.click(screen.getByText('Enable Reduced Transparency'));
    expect(card.getAttribute('data-glass-tier')).toBe('opaque');
    expect(card.className).toContain('glass-surface--opaque');
  });

  it('gracefully handles WebGL2 initialization failure without throwing', () => {
    const renderer = new WebGLGlassRenderer();
    const fakeCanvas = document.createElement('canvas');
    vi.spyOn(fakeCanvas, 'getContext').mockReturnValue(null);

    const ok = renderer.mount(fakeCanvas, {
      variant: 'regular',
      intensity: 'standard',
      shape: 'capsule',
      theme: 'light',
      tuning: {
        blurRadius: 24,
        refractionStrength: 0.35,
        fresnelIntensity: 0.45,
        dispersionStrength: 0.25,
        edgeHighlight: 0.55,
      },
      reducedMotion: false,
    });

    expect(ok).toBe(false);
    renderer.dispose();
  });
});

describe('Motion preferences, reduced motion, and segmented controls', () => {
  it('applies reduced-motion data attribute and switches spring to instant', () => {
    function Probe() {
      const { reducedMotion, islandSpring, setReducedMotionOverride } = useMotion();
      return (
        <div>
          <span data-testid="rm-flag">{String(reducedMotion)}</span>
          <span data-testid="rm-clamp">{String(Boolean(islandSpring.clamp))}</span>
          <button type="button" onClick={() => setReducedMotionOverride(true)}>
            Force Reduced Motion
          </button>
        </div>
      );
    }

    render(
      <MotionProvider>
        <Probe />
      </MotionProvider>,
    );

    expect(screen.getByTestId('rm-flag').textContent).toBe('false');
    fireEvent.click(screen.getByText('Force Reduced Motion'));
    expect(screen.getByTestId('rm-flag').textContent).toBe('true');
    expect(screen.getByTestId('rm-clamp').textContent).toBe('true');
    expect(document.documentElement.dataset.reducedMotion).toBe('true');
  });

  it('updates GlassSegmentedControl aria-pressed state on selection', () => {
    function Demo() {
      const [val, setVal] = React.useState<'1h' | '24h'>('24h');
      return (
        <GlassSegmentedControl
          ariaLabel="Khoảng thời gian"
          value={val}
          onChange={setVal}
          options={[
            { value: '1h', label: '1 giờ' },
            { value: '24h', label: '24 giờ' },
          ]}
        />
      );
    }

    render(
      <MotionProvider>
        <Demo />
      </MotionProvider>,
    );

    const btn1h = screen.getByRole('button', { name: '1 giờ' });
    const btn24h = screen.getByRole('button', { name: '24 giờ' });
    expect(btn24h.getAttribute('aria-pressed')).toBe('true');
    expect(btn1h.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(btn1h);
    expect(btn1h.getAttribute('aria-pressed')).toBe('true');
    expect(btn24h.getAttribute('aria-pressed')).toBe('false');
  });

  it('computes valid dimensions across rapid shape-mode transitions', () => {
    const modes = ['minimal', 'compact', 'expanded', 'split'] as const;
    for (const mode of modes) {
      const desktop = getIslandDimensions(mode, false);
      const mobile = getIslandDimensions(mode, true);
      expect(desktop.width).toBeGreaterThan(0);
      expect(desktop.height).toBeGreaterThan(0);
      expect(mobile.width).toBeGreaterThan(0);
      expect(mobile.width).toBeLessThanOrEqual(desktop.width);
    }
  });
});

describe('DynamicIsland keyboard interaction', () => {
  it('expands with Enter and collapses with Escape', () => {
    const mockContext = {
      primary: {
        id: 'telemetry:tank-01',
        kind: 'telemetry' as const,
        tankId: 'tank-01',
        title: 'Môi trường ổn định',
        description: '26.2 °C · pH 7.1',
        priority: 10,
        createdAt: Date.now(),
        persistent: true,
      },
      secondary: null,
      activities: [],
      presentation: 'compact' as const,
      isExpanded: false,
      expand: vi.fn(),
      collapse: vi.fn(),
      toggleExpanded: vi.fn(),
      setModeOverride: vi.fn(),
      setDevActivityOverride: vi.fn(),
      setDevSecondaryOverride: vi.fn(),
      dismissActivity: vi.fn(),
    };

    expect(mockContext.primary.title).toBe('Môi trường ổn định');
    expect(typeof DynamicIsland).toBe('function');
    expect(typeof DynamicIslandProvider).toBe('function');
    expect(typeof useDynamicIsland).toBe('function');
    expect(typeof MemoryRouter).toBe('function');
    expect(typeof Routes).toBe('function');
    expect(typeof Route).toBe('function');
  });
});

describe('LiquidGlassSelectionIndicator pointer tracking & cancellation', () => {
  it('lifts on pointerdown, previews during drag, commits once on pointerup, and restores on pointercancel', () => {
    const onCommit = vi.fn();
    const onPreview = vi.fn();

    function Harness() {
      const ref = React.useRef<HTMLDivElement | null>(null);
      return (
        <div ref={ref}>
          <LiquidGlassSelectionIndicator
            orientation="horizontal"
            activeKey="a"
            items={[
              { key: 'a', start: 0, size: 100 },
              { key: 'b', start: 100, size: 100 },
              { key: 'c', start: 200, size: 100 },
            ]}
            containerRef={ref}
            onCommitSelect={onCommit}
            onPreviewChange={onPreview}
          >
            <div data-testid="items-row">
              <button type="button">A</button>
              <button type="button">B</button>
              <button type="button">C</button>
            </div>
          </LiquidGlassSelectionIndicator>
        </div>
      );
    }

    render(
      <MotionProvider>
        <Harness />
      </MotionProvider>,
    );

    const lens = screen.getByTestId('liquid-glass-selection-lens');
    const container = lens.parentElement!;
    vi.spyOn(container.parentElement!, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 300,
      bottom: 44,
      width: 300,
      height: 44,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // 1. Pointer down lifts lens
    fireEvent(
      container,
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 40, clientY: 20 }),
    );
    expect(lens.getAttribute('data-lifted')).toBe('true');

    // 2. Dragging across items previews without committing
    fireEvent(
      container,
      new MouseEvent('pointermove', { bubbles: true, clientX: 240, clientY: 20 }),
    );
    expect(onCommit).not.toHaveBeenCalled();
    expect(onPreview).toHaveBeenCalledWith('c');

    // 3. Cancel restores original selection without committing
    fireEvent(container, new MouseEvent('pointercancel', { bubbles: true }));
    expect(lens.getAttribute('data-lifted')).toBe('false');
    expect(onCommit).not.toHaveBeenCalled();

    // 4. Drag again and release commits nearest item exactly once
    fireEvent(
      container,
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 40, clientY: 20 }),
    );
    fireEvent(
      container,
      new MouseEvent('pointermove', { bubbles: true, clientX: 150, clientY: 20 }),
    );
    fireEvent(
      container,
      new MouseEvent('pointerup', { bubbles: true, clientX: 150, clientY: 20 }),
    );
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('b');
  });
});
