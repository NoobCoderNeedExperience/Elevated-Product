import * as React from 'react';
import { useAppRuntime } from '@/app/providers/app-runtime-context';
import { useAuth } from '@/app/providers/auth-context';
import { useSelectedTank } from '@/app/providers/selected-tank-context';
import {
  FEED_COMMAND_EVENT,
  mapFeedReasonVi,
  type ActiveFeedCommandMeta,
} from '@/features/feeding/useFeedingCommandMachine';
import { useFeedingSchedule, useLatestTelemetry } from '@/hooks/useAquariumQueries';
import { assessSensor, deriveAquariumStatus } from '@/lib/aquarium-status';
import { formatPh, formatRelativeTimeVi, formatTemperature, getSensorTimestamp } from '@/lib/format';
import { computeNextScheduledRun } from '@/lib/schedule';
import { AppApiError } from '@/services/api/errors';
import { DynamicIslandContext, type DynamicIslandContextValue } from './dynamic-island-context';
import { IslandActivityQueue } from './IslandActivityQueue';
import {
  ISLAND_PRIORITY,
  type IslandActivity,
  type IslandPresentation,
} from './island.types';


const ACTIVE_CMD_STORAGE_PREFIX = 'elevated_active_feed_cmd_v1_';

function readStoredFeedCommand(tankId: string): ActiveFeedCommandMeta | null {
  if (typeof window === 'undefined' || !tankId) return null;
  try {
    const raw = window.sessionStorage.getItem(`${ACTIVE_CMD_STORAGE_PREFIX}${tankId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveFeedCommandMeta;
    return parsed.tankId === tankId ? parsed : null;
  } catch {
    return null;
  }
}

export function DynamicIslandProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { selectedTankId, referenceRanges } = useSelectedTank();
  const { aquariumService } = useAppRuntime();

  const latestQuery = useLatestTelemetry(selectedTankId);
  const scheduleQuery = useFeedingSchedule(selectedTankId);

  const queueRef = React.useRef<IslandActivityQueue>(new IslandActivityQueue());
  const [tick, setTick] = React.useState(0);
  const [isExpanded, setIsExpanded] = React.useState(false);
  const [modeOverride, setModeOverride] = React.useState<IslandPresentation | null>(null);
  const [devActivityOverride, setDevActivityOverride] = React.useState<IslandActivity | null>(null);
  const [devSecondaryOverride, setDevSecondaryOverride] = React.useState<IslandActivity | null>(null);
  const [feedCommand, setFeedCommand] = React.useState<ActiveFeedCommandMeta | null>(() =>
    readStoredFeedCommand(selectedTankId),
  );
  const prevUserIdRef = React.useRef<string | null>(null);
  const prevFeedStatusRef = React.useRef<string>('idle');

  const bump = React.useCallback(() => setTick((t) => t + 1), []);

  // Clear private activity state immediately on logout or user/account change
  React.useEffect(() => {
    const uid = user?.uid ?? null;
    if (prevUserIdRef.current !== uid) {
      queueRef.current.clear();
      setIsExpanded(false);
      setFeedCommand(uid ? readStoredFeedCommand(selectedTankId) : null);
      prevUserIdRef.current = uid;
      bump();
    }
  }, [user?.uid, selectedTankId, bump]);

  // Reload stored feed command when tank changes
  React.useEffect(() => {
    if (!user) {
      setFeedCommand(null);
      return;
    }
    setFeedCommand(readStoredFeedCommand(selectedTankId));
  }, [user, selectedTankId]);

  // Subscribe to live feed-command updates from useFeedingCommandMachine
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ tankId: string; command: ActiveFeedCommandMeta | null }>;
      if (custom.detail?.tankId === selectedTankId) {
        setFeedCommand(custom.detail.command);
      }
    };
    window.addEventListener(FEED_COMMAND_EVENT, handler);
    return () => window.removeEventListener(FEED_COMMAND_EVENT, handler);
  }, [selectedTankId]);

  // Background fallback poll if user navigates away from FeedingPage while command is in-flight
  React.useEffect(() => {
    if (
      !user ||
      !feedCommand ||
      !feedCommand.commandId ||
      feedCommand.tankId !== selectedTankId ||
      (feedCommand.status !== 'pending' && feedCommand.status !== 'accepted')
    ) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setInterval(async () => {
      try {
        const res = await aquariumService.getFeedCommand(
          selectedTankId,
          feedCommand.commandId,
          controller.signal,
        );
        if (res.status !== feedCommand.status) {
          const updated: ActiveFeedCommandMeta = {
            ...feedCommand,
            status: res.status,
            reason: res.reason,
            reportedAt: res.reported_at,
            receivedAt: res.received_at,
          };
          window.sessionStorage.setItem(
            `${ACTIVE_CMD_STORAGE_PREFIX}${selectedTankId}`,
            JSON.stringify(updated),
          );
          setFeedCommand(updated);
        }
      } catch {
        // Ignore transient background poll errors; FeedingPage handles explicit errors
      }
    }, 2500);

    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [aquariumService, feedCommand, selectedTankId, user]);

  // Sync telemetry, warnings, and auth errors into queue
  React.useEffect(() => {
    const queue = queueRef.current;
    if (!user) {
      queue.clear();
      bump();
      return;
    }

    const uid = user.uid;
    const now = Date.now();
    queue.removeByPrefix(`telemetry:${selectedTankId}`);
    queue.removeByPrefix(`warning:${selectedTankId}`);
    queue.removeByPrefix(`auth:${selectedTankId}`);

    if (latestQuery.error instanceof AppApiError && latestQuery.error.kind === 'forbidden') {
      queue.upsert({
        id: `auth:${selectedTankId}`,
        kind: 'authentication',
        tankId: selectedTankId,
        userId: uid,
        title: 'Không có quyền truy cập bể',
        description: `Tài khoản hiện tại không có quyền xem ${selectedTankId}.`,
        statusLabel: 'Bị từ chối',
        tone: 'critical',
        priority: ISLAND_PRIORITY.AUTH_REVOKED,
        createdAt: now,
        persistent: true,
        actionLabel: 'Xem cài đặt',
        actionTo: '/settings',
      });
      bump();
      return;
    }

    const latest = latestQuery.data;
    if (!latest) {
      bump();
      return;
    }

    const overall = deriveAquariumStatus(latest, referenceRanges);
    const tempAssess = assessSensor(
      latest.temperature,
      referenceRanges.tempMin,
      referenceRanges.tempMax,
      'Nhiệt độ',
    );
    const phAssess = assessSensor(latest.ph, referenceRanges.phMin, referenceRanges.phMax, 'Độ pH');
    const tempTs = getSensorTimestamp(latest.temperature);

    // Offline warning
    if (!latest.device_online) {
      queue.upsert({
        id: `warning:${selectedTankId}:offline`,
        kind: 'connection',
        tankId: selectedTankId,
        userId: uid,
        title: 'ESP32 ngoại tuyến',
        description: 'Thiết bị mất kết nối quá 45 giây. Đã khóa cho ăn thủ công.',
        metricText: 'Ngoại tuyến',
        statusLabel: 'Ngoại tuyến',
        tone: 'critical',
        priority: ISLAND_PRIORITY.CRITICAL_WARNING,
        createdAt: now,
        persistent: true,
        actionLabel: 'Kiểm tra',
        actionTo: '/feeding',
      });
    } else if (tempAssess.kind === 'out_of_range') {
      queue.upsert({
        id: `warning:${selectedTankId}:temp_range`,
        kind: 'warning',
        tankId: selectedTankId,
        userId: uid,
        title:
          (latest.temperature.value ?? 0) > referenceRanges.tempMax
            ? 'Nhiệt độ nước cao'
            : 'Nhiệt độ nước thấp',
        description: tempAssess.detail,
        metricText: formatTemperature(latest.temperature.value),
        statusLabel: tempAssess.label,
        tone: 'critical',
        priority: ISLAND_PRIORITY.CRITICAL_WARNING,
        createdAt: now,
        persistent: true,
        actionLabel: 'Giám sát',
        actionTo: '/monitoring',
      });
    } else if (phAssess.kind === 'out_of_range') {
      queue.upsert({
        id: `warning:${selectedTankId}:ph_range`,
        kind: 'warning',
        tankId: selectedTankId,
        userId: uid,
        title: 'Độ pH ngoài ngưỡng',
        description: phAssess.detail,
        metricText: `pH ${formatPh(latest.ph.value)}`,
        statusLabel: phAssess.label,
        tone: 'critical',
        priority: ISLAND_PRIORITY.CRITICAL_WARNING,
        createdAt: now,
        persistent: true,
        actionLabel: 'Giám sát',
        actionTo: '/monitoring',
      });
    } else if (
      tempAssess.kind === 'error' ||
      tempAssess.kind === 'missing' ||
      tempAssess.kind === 'stale' ||
      phAssess.kind === 'error' ||
      phAssess.kind === 'missing' ||
      phAssess.kind === 'stale'
    ) {
      const issueLabel =
        tempAssess.kind !== 'ok' ? `Nhiệt độ: ${tempAssess.label}` : `pH: ${phAssess.label}`;
      queue.upsert({
        id: `warning:${selectedTankId}:sensor_health`,
        kind: 'warning',
        tankId: selectedTankId,
        userId: uid,
        title: issueLabel,
        description: tempAssess.kind !== 'ok' ? tempAssess.detail : phAssess.detail,
        statusLabel: 'Chú ý',
        tone: 'warning',
        priority: ISLAND_PRIORITY.CRITICAL_WARNING - 2,
        createdAt: now,
        persistent: true,
        actionLabel: 'Giám sát',
        actionTo: '/monitoring',
      });
    } else if (latest.ph.status === 'ok' && !latest.ph.calibration_id) {
      queue.upsert({
        id: `warning:${selectedTankId}:ph_cal`,
        kind: 'warning',
        tankId: selectedTankId,
        userId: uid,
        title: 'Thiếu hiệu chuẩn pH',
        description: 'Cảm biến pH chưa có mã hiệu chuẩn.',
        metricText: `pH ${formatPh(latest.ph.value)}`,
        statusLabel: 'Cần hiệu chuẩn',
        tone: 'warning',
        priority: 55,
        createdAt: now,
        persistent: true,
        actionLabel: 'Cài đặt',
        actionTo: '/settings',
      });
    }

    // Routine telemetry summary (never marked healthy if overall !== stable)
    const tempDisplay = tempAssess.hasValidValue ? formatTemperature(latest.temperature.value) : '—';
    const phDisplay = phAssess.hasValidValue ? `pH ${formatPh(latest.ph.value)}` : 'pH —';
    const freshness = tempTs.iso ? formatRelativeTimeVi(tempTs.iso) : 'Chưa rõ';

    queue.upsert({
      id: `telemetry:${selectedTankId}`,
      kind: 'telemetry',
      tankId: selectedTankId,
      userId: uid,
      title: overall.kind === 'stable' ? 'Môi trường ổn định' : overall.badgeText,
      description: `${tempDisplay} · ${phDisplay} · Cập nhật ${freshness}`,
      metricText: `${tempDisplay} · ${phDisplay}`,
      statusLabel: overall.kind === 'stable' ? 'Ổn định' : overall.badgeText,
      tone:
        overall.kind === 'stable'
          ? 'healthy'
          : overall.kind === 'critical' || overall.kind === 'offline'
            ? 'critical'
            : 'warning',
      priority: ISLAND_PRIORITY.ROUTINE_TELEMETRY,
      createdAt: now,
      persistent: true,
      actionLabel: 'Xem giám sát',
      actionTo: '/monitoring',
    });

    bump();
  }, [user, selectedTankId, latestQuery.data, latestQuery.error, referenceRanges, bump]);

  // Sync feeding schedule reminder
  React.useEffect(() => {
    const queue = queueRef.current;
    if (!user) return;
    queue.removeByPrefix(`schedule:${selectedTankId}`);
    const sched = scheduleQuery.data;
    if (sched) {
      const nextRun = sched.enabled ? computeNextScheduledRun(sched) : null;
      const nextTime = nextRun ? nextRun.hhMm : null;
      queue.upsert({
        id: `schedule:${selectedTankId}`,
        kind: 'schedule',
        tankId: selectedTankId,
        userId: user.uid,
        title: sched.enabled
          ? nextTime
            ? 'Lịch kế tiếp'
            : 'Lịch cho ăn đang bật'
          : 'Lịch cho ăn đang tắt',
        description: sched.enabled
          ? `Tự động cho ăn theo lịch (${sched.times.length} mốc/ngày).`
          : 'Chưa kích hoạt cho ăn tự động.',
        metricText: nextTime ?? (sched.enabled ? 'Đang bật' : 'Đã tắt'),
        statusLabel: sched.enabled ? 'Đang bật' : 'Đã tắt',
        tone: 'neutral',
        priority: ISLAND_PRIORITY.SCHEDULE_REMINDER,
        createdAt: Date.now(),
        persistent: true,
        actionLabel: 'Lịch cho ăn',
        actionTo: '/schedules',
      });
      bump();
    }
  }, [user, selectedTankId, scheduleQuery.data, bump]);

  // Sync feeding command lifecycle into queue
  React.useEffect(() => {
    const queue = queueRef.current;
    if (!user) return;
    const feedId = `feeding:${selectedTankId}`;
    queue.remove(feedId);

    if (!feedCommand || feedCommand.status === 'idle') {
      prevFeedStatusRef.current = 'idle';
      bump();
      return;
    }

    const uid = user.uid;
    const now = Date.now();
    const status = feedCommand.status;
    const prevStatus = prevFeedStatusRef.current;
    prevFeedStatusRef.current = status;

    const reasonText = mapFeedReasonVi(feedCommand.reason);

    switch (status) {
      case 'submitting':
        queue.upsert({
          id: feedId,
          kind: 'feeding',
          tankId: selectedTankId,
          userId: uid,
          title: 'Đang gửi yêu cầu cho ăn',
          description: `Bể ${selectedTankId} · Đang kết nối máy chủ`,
          statusLabel: 'Đang gửi',
          tone: 'active',
          priority: ISLAND_PRIORITY.FEED_ACTIVE,
          createdAt: now,
          persistent: true,
          isIndeterminate: true,
          actionLabel: 'Chi tiết',
          actionTo: '/feeding',
        });
        if (prevStatus !== 'submitting') setIsExpanded(true);
        break;

      case 'pending':
        queue.upsert({
          id: feedId,
          kind: 'feeding',
          tankId: selectedTankId,
          userId: uid,
          title: 'Đang chờ ESP32 phản hồi',
          description: 'Đang chờ thiết bị xác nhận nhận lệnh.',
          statusLabel: 'Đang chờ',
          tone: 'active',
          priority: ISLAND_PRIORITY.FEED_ACTIVE,
          createdAt: now,
          persistent: true,
          isIndeterminate: true,
          actionLabel: 'Theo dõi',
          actionTo: '/feeding',
        });
        break;

      case 'accepted':
        queue.upsert({
          id: feedId,
          kind: 'feeding',
          tankId: selectedTankId,
          userId: uid,
          title: 'ESP32 đã nhận lệnh',
          description: 'Thiết bị đang thực thi chu trình servo.',
          statusLabel: 'Đã nhận',
          tone: 'active',
          priority: ISLAND_PRIORITY.FEED_ACTIVE,
          createdAt: now,
          persistent: true,
          isIndeterminate: true,
          actionLabel: 'Theo dõi',
          actionTo: '/feeding',
        });
        break;

      case 'completed':
        queue.upsert({
          id: feedId,
          kind: 'feedback',
          tankId: selectedTankId,
          userId: uid,
          title: 'Chu trình servo đã hoàn tất',
          description: 'Chưa xác nhận thức ăn đã rơi.',
          statusLabel: 'Hoàn tất',
          tone: 'healthy',
          priority: ISLAND_PRIORITY.FEED_COMPLETED,
          createdAt: now,
          expiresAt: now + 3800,
          persistent: false,
          actionLabel: 'Lịch sử',
          actionTo: '/feeding',
        });
        break;

      case 'blocked':
        queue.upsert({
          id: feedId,
          kind: 'warning',
          tankId: selectedTankId,
          userId: uid,
          title:
            feedCommand.reason === 'feed_cooldown'
              ? 'Lệnh bị chặn — đang trong thời gian nghỉ an toàn'
              : 'Lệnh cho ăn bị chặn',
          description: reasonText ?? 'Điều kiện an toàn tại thiết bị chưa đạt.',
          statusLabel: 'Bị chặn',
          tone: 'critical',
          priority: ISLAND_PRIORITY.FEED_ERROR_OR_BLOCKED,
          createdAt: now,
          persistent: true,
          actionLabel: 'Xem lý do',
          actionTo: '/feeding',
        });
        if (prevStatus !== 'blocked') setIsExpanded(true);
        break;

      case 'failed':
        queue.upsert({
          id: feedId,
          kind: 'warning',
          tankId: selectedTankId,
          userId: uid,
          title: 'Không thể xác nhận kết quả',
          description: reasonText ?? feedCommand.errorMessage ?? 'Kiểm tra lịch sử cho ăn.',
          statusLabel: 'Thất bại',
          tone: 'critical',
          priority: ISLAND_PRIORITY.FEED_ERROR_OR_BLOCKED,
          createdAt: now,
          persistent: true,
          actionLabel: 'Lịch sử',
          actionTo: '/feeding',
        });
        if (prevStatus !== 'failed') setIsExpanded(true);
        break;

      case 'expired':
        queue.upsert({
          id: feedId,
          kind: 'warning',
          tankId: selectedTankId,
          userId: uid,
          title: 'Lệnh đã hết hạn',
          description: 'ESP32 không phản hồi trong thời gian hiệu lực.',
          statusLabel: 'Hết hạn',
          tone: 'warning',
          priority: ISLAND_PRIORITY.FEED_ERROR_OR_BLOCKED,
          createdAt: now,
          persistent: true,
          actionLabel: 'Lịch sử',
          actionTo: '/feeding',
        });
        break;

      case 'duplicate':
        queue.upsert({
          id: feedId,
          kind: 'feedback',
          tankId: selectedTankId,
          userId: uid,
          title: 'Lệnh trùng với yêu cầu đã xử lý',
          description: 'Hệ thống giữ nguyên trạng thái lệnh trước đó.',
          statusLabel: 'Trùng lặp',
          tone: 'warning',
          priority: ISLAND_PRIORITY.FEED_COMPLETED,
          createdAt: now,
          expiresAt: now + 4500,
          persistent: false,
          actionLabel: 'Lịch sử',
          actionTo: '/feeding',
        });
        break;

      case 'ambiguous_error':
        queue.upsert({
          id: feedId,
          kind: 'warning',
          tankId: selectedTankId,
          userId: uid,
          title: 'Chưa rõ máy chủ đã nhận lệnh hay chưa',
          description: 'Dùng lịch sử (GET) để đối soát trước khi gửi lại.',
          statusLabel: 'Cần đối soát',
          tone: 'critical',
          priority: ISLAND_PRIORITY.FEED_ERROR_OR_BLOCKED,
          createdAt: now,
          persistent: true,
          actionLabel: 'Kiểm tra lịch sử',
          actionTo: '/feeding',
        });
        if (prevStatus !== 'ambiguous_error') setIsExpanded(true);
        break;

      case 'poll_timeout':
        queue.upsert({
          id: feedId,
          kind: 'warning',
          tankId: selectedTankId,
          userId: uid,
          title: 'Chưa nhận được kết quả từ thiết bị',
          description: 'Hết thời gian chờ tự động. Kiểm tra lại trạng thái an toàn.',
          statusLabel: 'Chờ phản hồi',
          tone: 'warning',
          priority: ISLAND_PRIORITY.FEED_ERROR_OR_BLOCKED,
          createdAt: now,
          persistent: true,
          actionLabel: 'Kiểm tra lại',
          actionTo: '/feeding',
        });
        break;
    }

    bump();
  }, [user, selectedTankId, feedCommand, bump]);

  // Collapse completed feedback smoothly after expiry
  React.useEffect(() => {
    const queue = queueRef.current;
    const primary = queue.getPrimary(user?.uid, selectedTankId);
    if (!primary?.expiresAt) return;
    const remaining = Math.max(0, primary.expiresAt - Date.now());
    const timer = window.setTimeout(() => {
      queue.pruneExpired(Date.now());
      setIsExpanded(false);
      bump();
    }, remaining + 30);
    return () => window.clearTimeout(timer);
  }, [tick, user?.uid, selectedTankId, bump]);

  const activities = React.useMemo(
    () => queueRef.current.getOrdered(user?.uid, selectedTankId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tick, user?.uid, selectedTankId],
  );

  const primary = devActivityOverride ?? activities[0] ?? null;
  const secondary =
    devSecondaryOverride ??
    (devActivityOverride ? null : queueRef.current.getSecondary(user?.uid, selectedTankId));

  const presentation: IslandPresentation = React.useMemo(() => {
    if (modeOverride) return modeOverride;
    if (isExpanded) return 'expanded';
    if (secondary) return 'split';
    return 'compact';
  }, [modeOverride, isExpanded, secondary]);

  const expand = React.useCallback(() => {
    setModeOverride(null);
    setIsExpanded(true);
  }, []);

  const collapse = React.useCallback(() => {
    setModeOverride(null);
    setIsExpanded(false);
  }, []);

  const toggleExpanded = React.useCallback(() => {
    setModeOverride(null);
    setIsExpanded((v) => !v);
  }, []);

  const dismissActivity = React.useCallback(
    (id: string) => {
      queueRef.current.remove(id);
      bump();
    },
    [bump],
  );

  const value = React.useMemo<DynamicIslandContextValue>(
    () => ({
      primary,
      secondary,
      activities,
      presentation,
      isExpanded,
      expand,
      collapse,
      toggleExpanded,
      setModeOverride,
      setDevActivityOverride,
      setDevSecondaryOverride,
      dismissActivity,
    }),
    [
      primary,
      secondary,
      activities,
      presentation,
      isExpanded,
      expand,
      collapse,
      toggleExpanded,
      dismissActivity,
    ],
  );

  return <DynamicIslandContext.Provider value={value}>{children}</DynamicIslandContext.Provider>;
}
