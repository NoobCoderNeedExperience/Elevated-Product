import * as React from 'react';
import {
  ISLAND_PRIORITY,
  type IslandActivity,
  type IslandPresentation,
} from '@/components/dynamic-island/island.types';
import { GlassSegmentedControl } from '@/components/liquid-glass/GlassSegmentedControl';
import { GlassSurface } from '@/components/liquid-glass/GlassSurface';
import { MOTION_SPRINGS } from '@/components/motion/MotionTokens';
import { DEFAULT_GLASS_TUNING, useMotion } from '@/components/motion/motion-context';
import { Switch } from '@/components/ui/Switch';
import { useDynamicIsland } from '@/hooks/useDynamicIsland';
import { useGlassCapabilities } from '@/hooks/useGlassCapabilities';

type DemoFeedState =
  | 'none'
  | 'submitting'
  | 'pending'
  | 'accepted'
  | 'completed'
  | 'blocked'
  | 'failed'
  | 'ambiguous_error'
  | 'poll_timeout';

type DemoWarningState = 'none' | 'temp_high' | 'ph_out' | 'offline' | 'stale';

function buildDemoFeedActivity(state: DemoFeedState): IslandActivity | null {
  if (state === 'none') return null;
  const now = Date.now();
  const base = {
    id: 'dev:feed',
    tankId: 'tank-01',
    createdAt: now,
    persistent: true,
    actionLabel: 'Cho cá ăn',
    actionTo: '/feeding',
  };

  switch (state) {
    case 'submitting':
      return {
        ...base,
        kind: 'feeding',
        title: 'Đang gửi yêu cầu cho ăn',
        description: 'Bể tank-01 · Fixture mô phỏng (không gửi POST)',
        statusLabel: 'Đang gửi',
        tone: 'active',
        priority: ISLAND_PRIORITY.FEED_ACTIVE,
        isIndeterminate: true,
      };
    case 'pending':
      return {
        ...base,
        kind: 'feeding',
        title: 'Đang chờ ESP32 phản hồi',
        description: 'Đang chờ thiết bị xác nhận nhận lệnh.',
        statusLabel: 'Đang chờ',
        tone: 'active',
        priority: ISLAND_PRIORITY.FEED_ACTIVE,
        isIndeterminate: true,
      };
    case 'accepted':
      return {
        ...base,
        kind: 'feeding',
        title: 'ESP32 đã nhận lệnh',
        description: 'Thiết bị đang thực thi chu trình servo.',
        statusLabel: 'Đã nhận',
        tone: 'active',
        priority: ISLAND_PRIORITY.FEED_ACTIVE,
        isIndeterminate: true,
      };
    case 'completed':
      return {
        ...base,
        kind: 'feedback',
        title: 'Chu trình servo đã hoàn tất',
        description: 'Chưa xác nhận thức ăn đã rơi.',
        statusLabel: 'Hoàn tất',
        tone: 'healthy',
        priority: ISLAND_PRIORITY.FEED_COMPLETED,
      };
    case 'blocked':
      return {
        ...base,
        kind: 'warning',
        title: 'Lệnh bị chặn — đang trong thời gian nghỉ an toàn',
        description: 'Giãn cách tối thiểu 5 phút giữa hai lần cho ăn.',
        statusLabel: 'Bị chặn',
        tone: 'critical',
        priority: ISLAND_PRIORITY.FEED_ERROR_OR_BLOCKED,
      };
    case 'failed':
      return {
        ...base,
        kind: 'warning',
        title: 'Không thể xác nhận kết quả',
        description: 'ESP32 bị khởi động lại trong khi cho ăn.',
        statusLabel: 'Thất bại',
        tone: 'critical',
        priority: ISLAND_PRIORITY.FEED_ERROR_OR_BLOCKED,
      };
    case 'ambiguous_error':
      return {
        ...base,
        kind: 'warning',
        title: 'Chưa rõ máy chủ đã nhận lệnh hay chưa',
        description: 'Kiểm tra lịch sử bằng GET trước khi gửi lại.',
        statusLabel: 'Cần đối soát',
        tone: 'critical',
        priority: ISLAND_PRIORITY.FEED_ERROR_OR_BLOCKED,
      };
    case 'poll_timeout':
      return {
        ...base,
        kind: 'warning',
        title: 'Chưa nhận được kết quả từ thiết bị',
        description: 'Hết thời gian chờ tự động.',
        statusLabel: 'Chờ phản hồi',
        tone: 'warning',
        priority: ISLAND_PRIORITY.FEED_ERROR_OR_BLOCKED,
      };
  }
}

function buildDemoWarningActivity(state: DemoWarningState): IslandActivity | null {
  if (state === 'none') return null;
  const now = Date.now();
  const base = {
    id: 'dev:warning',
    tankId: 'tank-01',
    createdAt: now,
    persistent: true,
    actionLabel: 'Giám sát',
    actionTo: '/monitoring',
  };

  switch (state) {
    case 'temp_high':
      return {
        ...base,
        kind: 'warning',
        title: 'Nhiệt độ nước cao',
        description: 'Nhiệt độ vượt ngưỡng tham chiếu 24–28 °C.',
        metricText: '30.4 °C',
        statusLabel: 'Cao hơn ngưỡng',
        tone: 'critical',
        priority: ISLAND_PRIORITY.CRITICAL_WARNING,
      };
    case 'ph_out':
      return {
        ...base,
        kind: 'warning',
        title: 'Độ pH ngoài ngưỡng',
        description: 'Độ pH nằm ngoài khoảng 6.5–7.5.',
        metricText: 'pH 8.3',
        statusLabel: 'Ngoài ngưỡng',
        tone: 'critical',
        priority: ISLAND_PRIORITY.CRITICAL_WARNING,
      };
    case 'offline':
      return {
        ...base,
        kind: 'connection',
        title: 'ESP32 ngoại tuyến',
        description: 'Thiết bị mất kết nối quá 45 giây.',
        metricText: 'Ngoại tuyến',
        statusLabel: 'Ngoại tuyến',
        tone: 'critical',
        priority: ISLAND_PRIORITY.CRITICAL_WARNING,
      };
    case 'stale':
      return {
        ...base,
        kind: 'warning',
        title: 'Nhiệt độ: Dữ liệu cũ',
        description: 'Chưa có mẫu mới trong hơn 30 giây.',
        metricText: '26.2 °C',
        statusLabel: 'Cần kiểm tra',
        tone: 'warning',
        priority: ISLAND_PRIORITY.CRITICAL_WARNING - 2,
      };
  }
}

export function MotionLabPage() {
  const {
    appearance,
    setAppearance,
    reducedMotion,
    setReducedMotionOverride,
    reducedTransparency,
    setReducedTransparencyOverride,
    islandSpring,
    setSpringOverride,
    glassTuning,
    setGlassTuning,
    tierOverride,
    setTierOverride,
  } = useMotion();

  const {
    presentation,
    setModeOverride,
    setDevActivityOverride,
    setDevSecondaryOverride,
  } = useDynamicIsland();
  const capabilities = useGlassCapabilities(true);

  const [demoFeed, setDemoFeed] = React.useState<DemoFeedState>('none');
  const [demoWarning, setDemoWarning] = React.useState<DemoWarningState>('none');

  React.useEffect(() => {
    const feedAct = buildDemoFeedActivity(demoFeed);
    const warnAct = buildDemoWarningActivity(demoWarning);
    if (warnAct && feedAct) {
      setDevActivityOverride(warnAct);
      setDevSecondaryOverride(feedAct);
    } else {
      setDevActivityOverride(warnAct ?? feedAct);
      setDevSecondaryOverride(null);
    }
  }, [demoFeed, demoWarning, setDevActivityOverride, setDevSecondaryOverride]);

  // Clean up dev overrides when leaving Motion Lab
  React.useEffect(() => {
    return () => {
      setModeOverride(null);
      setDevActivityOverride(null);
      setDevSecondaryOverride(null);
    };
  }, [setModeOverride, setDevActivityOverride, setDevSecondaryOverride]);

  return (
    <div className="space-y-6">
      <div>
        <span className="inline-block rounded-full bg-teal-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--brand-primary)]">
          Development Only
        </span>
        <h1 className="mt-2 font-heading text-2xl font-bold text-[var(--text-primary)]">
          Motion & Liquid Glass Laboratory
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Công cụ kiểm thử chuyển động Dynamic Island, vật liệu quang học WebGL2/CSS và fallback trợ năng.
          Không gửi lệnh thật tới thiết bị.
        </p>
      </div>

      {/* Optical Glass Live Stage */}
      <section className="relative overflow-hidden rounded-2xl border border-[var(--border-default)] p-6">
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-br from-cyan-500/35 via-teal-600/25 to-slate-900/40"
        />
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">
            Optical Glass Stage (Active Tier: <code className="font-measurement">{capabilities.activeTier}</code>)
          </span>
          <span>
            WebGL2: {capabilities.supportsWebGL2 ? 'Yes' : 'No'} · WebGPU:{' '}
            {capabilities.supportsWebGPU ? 'Yes' : 'No'} · BackdropFilter:{' '}
            {capabilities.supportsBackdropFilter ? 'Yes' : 'No'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <GlassSurface variant="regular" shape="superellipse" optical className="p-4">
            <p className="font-heading text-sm font-semibold">Regular Optical Glass</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Refraction, Fresnel rim, and anti-aliased SDF boundary.
            </p>
          </GlassSurface>
          <GlassSurface variant="clear" shape="superellipse" optical className="p-4">
            <p className="font-heading text-sm font-semibold">Clear Optical Glass</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Higher translucency with chromatic edge dispersion.
            </p>
          </GlassSurface>
          <GlassSurface variant="dark" shape="capsule" optical className="p-4">
            <p className="font-heading text-sm font-semibold text-white">Dark Capsule Glass</p>
            <p className="mt-1 text-xs text-slate-300">
              Dynamic Island dark surface material.
            </p>
          </GlassSurface>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Dynamic Island Controls */}
        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
          <h2 className="font-heading text-base font-semibold">Dynamic Island Fixtures</h2>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Presentation Mode</label>
            <div>
              <GlassSegmentedControl<IslandPresentation>
                ariaLabel="Dynamic Island presentation mode"
                value={presentation}
                onChange={(m) => setModeOverride(m)}
                options={[
                  { value: 'minimal', label: 'Minimal' },
                  { value: 'compact', label: 'Compact' },
                  { value: 'expanded', label: 'Expanded' },
                  { value: 'split', label: 'Split' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="dev-feed-state" className="text-xs font-medium text-[var(--text-secondary)]">
                Feeding Command Fixture
              </label>
              <select
                id="dev-feed-state"
                value={demoFeed}
                onChange={(e) => setDemoFeed(e.target.value as DemoFeedState)}
                className="w-full min-h-[40px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 text-xs"
              >
                <option value="none">None (Live state)</option>
                <option value="submitting">submitting</option>
                <option value="pending">pending</option>
                <option value="accepted">accepted</option>
                <option value="completed">completed</option>
                <option value="blocked">blocked</option>
                <option value="failed">failed</option>
                <option value="ambiguous_error">ambiguous_error</option>
                <option value="poll_timeout">poll_timeout</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="dev-warn-state" className="text-xs font-medium text-[var(--text-secondary)]">
                Sensor / Device Warning Fixture
              </label>
              <select
                id="dev-warn-state"
                value={demoWarning}
                onChange={(e) => setDemoWarning(e.target.value as DemoWarningState)}
                className="w-full min-h-[40px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 text-xs"
              >
                <option value="none">None</option>
                <option value="temp_high">High temperature</option>
                <option value="ph_out">Out-of-range pH</option>
                <option value="offline">ESP32 offline</option>
                <option value="stale">Stale data</option>
              </select>
            </div>
          </div>
        </section>

        {/* Appearance & Accessibility Controls */}
        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
          <h2 className="font-heading text-base font-semibold">Appearance & Accessibility</h2>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Theme Appearance</label>
            <div>
              <GlassSegmentedControl<'system' | 'light' | 'dark'>
                ariaLabel="Theme appearance"
                value={appearance}
                onChange={setAppearance}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
              />
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Reduced Motion</span>
            <Switch
              checked={reducedMotion}
              onCheckedChange={(checked) => setReducedMotionOverride(checked)}
              aria-label="Toggle Reduced Motion"
            />
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Reduced Transparency (Tier 0 Opaque)</span>
            <Switch
              checked={reducedTransparency}
              onCheckedChange={(checked) => setReducedTransparencyOverride(checked)}
              aria-label="Toggle Reduced Transparency"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="dev-tier" className="text-xs font-medium text-[var(--text-secondary)]">
              Glass Rendering Tier
            </label>
            <select
              id="dev-tier"
              value={tierOverride}
              onChange={(e) =>
                setTierOverride(e.target.value as 'auto' | 'opaque' | 'css' | 'webgl2' | 'webgpu')
              }
              className="w-full min-h-[40px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 text-xs"
            >
              <option value="auto">Auto (Capability-based)</option>
              <option value="opaque">Tier 0 — Opaque Fallback</option>
              <option value="css">Tier 1 — CSS Glass</option>
              <option value="webgl2">Tier 2 — Optical WebGL2</option>
              <option value="webgpu">Tier 3 — WebGPU (with fallback)</option>
            </select>
          </div>
        </section>

        {/* Optical & Spring Tuning */}
        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-base font-semibold">Optical & Spring Parameters</h2>
            <button
              type="button"
              onClick={() => {
                setGlassTuning(DEFAULT_GLASS_TUNING);
                setSpringOverride(MOTION_SPRINGS.island);
              }}
              className="text-xs font-medium text-[var(--brand-primary)] hover:underline cursor-pointer"
            >
              Reset defaults
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span>Refraction ({glassTuning.refractionStrength.toFixed(2)})</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={glassTuning.refractionStrength}
                onChange={(e) => setGlassTuning({ refractionStrength: Number(e.target.value) })}
                className="w-full"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span>Fresnel ({glassTuning.fresnelIntensity.toFixed(2)})</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={glassTuning.fresnelIntensity}
                onChange={(e) => setGlassTuning({ fresnelIntensity: Number(e.target.value) })}
                className="w-full"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span>Dispersion ({glassTuning.dispersionStrength.toFixed(2)})</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={glassTuning.dispersionStrength}
                onChange={(e) => setGlassTuning({ dispersionStrength: Number(e.target.value) })}
                className="w-full"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span>Edge Highlight ({glassTuning.edgeHighlight.toFixed(2)})</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={glassTuning.edgeHighlight}
                onChange={(e) => setGlassTuning({ edgeHighlight: Number(e.target.value) })}
                className="w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span>Island Mass ({islandSpring.mass.toFixed(2)})</span>
              <input
                type="range"
                min={0.3}
                max={2}
                step={0.05}
                value={islandSpring.mass}
                onChange={(e) => setSpringOverride({ mass: Number(e.target.value) })}
                className="w-full"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span>Island Tension ({islandSpring.tension})</span>
              <input
                type="range"
                min={120}
                max={480}
                step={10}
                value={islandSpring.tension}
                onChange={(e) => setSpringOverride({ tension: Number(e.target.value) })}
                className="w-full"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span>Island Friction ({islandSpring.friction})</span>
              <input
                type="range"
                min={12}
                max={45}
                step={1}
                value={islandSpring.friction}
                onChange={(e) => setSpringOverride({ friction: Number(e.target.value) })}
                className="w-full"
              />
            </label>
          </div>
        </section>
      </div>
    </div>
  );
}
