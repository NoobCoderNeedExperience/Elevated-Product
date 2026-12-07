import * as React from 'react';
import { useAppRuntime } from '@/app/providers/app-runtime-context';
import { AppApiError } from '@/services/api/errors';
import type { FeedCommandStatus } from '@/types/aquarium';

export type FeedingMachineState =
  | 'idle'
  | 'submitting'
  | FeedCommandStatus
  | 'ambiguous_error'
  | 'poll_timeout';

export interface ActiveFeedCommandMeta {
  tankId: string;
  commandId: string;
  idempotencyKey: string;
  status: FeedingMachineState;
  reason: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  reportedAt: string | null;
  receivedAt: string | null;
  errorMessage: string | null;
}

const ACTIVE_CMD_STORAGE_PREFIX = 'elevated_active_feed_cmd_v1_';
const POLL_INTERVAL_MS = 2_000;
const TRACKING_TIMEOUT_MS = 30_000;

export const FEED_STATUS_LABELS_VI: Record<FeedingMachineState, string> = {
  idle: 'Sẵn sàng nhận lệnh',
  submitting: 'Đang gửi yêu cầu đến máy chủ...',
  pending: 'Đang chờ thiết bị phản hồi.',
  accepted: 'ESP32 đã nhận lệnh.',
  completed: 'Chu trình servo đã hoàn tất.',
  blocked: 'Lệnh bị từ chối do điều kiện an toàn.',
  failed: 'Không thể xác nhận chu trình cho ăn.',
  expired: 'Lệnh đã hết hạn.',
  duplicate: 'Lệnh trùng với yêu cầu đã được xử lý.',
  ambiguous_error: 'Không rõ máy chủ đã nhận lệnh hay chưa. Kiểm tra lịch sử trước khi gửi lại.',
  poll_timeout: 'Hết thời gian chờ phản hồi tự động. Bạn có thể kiểm tra lại trạng thái.',
};

export function mapFeedReasonVi(reason: string | null | undefined): string | null {
  if (!reason) return null;
  switch (reason) {
    case 'feed_cooldown':
      return 'Đang trong thời gian giãn cách tối thiểu 5 phút giữa hai lần cho ăn.';
    case 'temp_out_of_range':
      return 'Nhiệt độ nước tại thiết bị nằm ngoài ngưỡng an toàn 24–28 °C.';
    case 'temp_stale':
      return 'Mẫu đo nhiệt độ tại chỗ của ESP32 đã cũ (quá 2 giây).';
    case 'sensor_invalid':
      return 'Cảm biến nhiệt độ trên ESP32 không hợp lệ.';
    case 'servo_error':
      return 'Lỗi cơ cấu servo khi thực hiện chu trình.';
    case 'reset_during_feed':
      return 'ESP32 bị khởi động lại trong khi đang cho ăn; không thể xác nhận hoàn tất.';
    default:
      return `Mã lý do từ thiết bị: ${reason}`;
  }
}

function isTerminalStatus(status: FeedingMachineState): boolean {
  return (
    status === 'completed' ||
    status === 'blocked' ||
    status === 'failed' ||
    status === 'expired' ||
    status === 'duplicate'
  );
}

function isPollingStatus(status: FeedingMachineState): boolean {
  return status === 'pending' || status === 'accepted';
}

function generateIdempotencyKey(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `click-${rand}`;
}

function loadSavedCommand(tankId: string): ActiveFeedCommandMeta | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(`${ACTIVE_CMD_STORAGE_PREFIX}${tankId}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ActiveFeedCommandMeta;
    if (parsed.tankId === tankId && parsed.commandId) {
      return parsed;
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

export const FEED_COMMAND_EVENT = 'elevated:feed-command-updated';

function notifyCommandChange(meta: ActiveFeedCommandMeta | null, tankId: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(FEED_COMMAND_EVENT, {
      detail: { tankId, command: meta },
    }),
  );
}

function saveCommandMeta(meta: ActiveFeedCommandMeta | null, tankId: string): void {
  if (typeof window === 'undefined') return;
  const key = `${ACTIVE_CMD_STORAGE_PREFIX}${tankId}`;
  if (!meta) {
    window.sessionStorage.removeItem(key);
    notifyCommandChange(null, tankId);
    return;
  }
  window.sessionStorage.setItem(key, JSON.stringify(meta));
  notifyCommandChange(meta, tankId);
}

export function useFeedingCommandMachine(tankId: string) {
  const { aquariumService, queryClient } = useAppRuntime();

  const [command, setCommand] = React.useState<ActiveFeedCommandMeta | null>(() =>
    loadSavedCommand(tankId),
  );
  const pollStartedAtRef = React.useRef<number | null>(null);
  const isSubmittingRef = React.useRef(false);

  // Reload saved command when tankId changes
  React.useEffect(() => {
    const saved = loadSavedCommand(tankId);
    setCommand(saved);
    pollStartedAtRef.current = saved && isPollingStatus(saved.status) ? Date.now() : null;
  }, [tankId]);

  const status: FeedingMachineState = command?.status ?? 'idle';
  const isInFlight = status === 'submitting' || isPollingStatus(status);

  const pollOnce = React.useCallback(
    async (targetTankId: string, commandId: string, signal?: AbortSignal) => {
      try {
        const res = await aquariumService.getFeedCommand(targetTankId, commandId, signal);
        setCommand((prev) => {
          if (!prev || prev.commandId !== commandId || prev.tankId !== targetTankId) {
            return prev;
          }
          const next: ActiveFeedCommandMeta = {
            ...prev,
            status: res.status,
            reason: res.reason,
            reportedAt: res.reported_at,
            receivedAt: res.received_at,
            errorMessage: null,
          };
          saveCommandMeta(next, targetTankId);
          return next;
        });

        if (isTerminalStatus(res.status)) {
          void queryClient.invalidateQueries({ queryKey: ['tank', targetTankId, 'feed-commands'] });
        }
      } catch (err) {
        if (err instanceof AppApiError && err.kind === 'aborted') return;
        setCommand((prev) => {
          if (!prev || prev.commandId !== commandId) return prev;
          return {
            ...prev,
            errorMessage:
              err instanceof Error ? err.message : 'Không thể kiểm tra trạng thái lệnh.',
          };
        });
      }
    },
    [aquariumService, queryClient],
  );

  // Poll every 2 seconds while pending or accepted
  React.useEffect(() => {
    if (!command || !isPollingStatus(command.status) || command.tankId !== tankId) {
      return;
    }

    if (pollStartedAtRef.current === null) {
      pollStartedAtRef.current = Date.now();
    }

    const abortController = new AbortController();

    const timer = window.setInterval(() => {
      const started = pollStartedAtRef.current ?? Date.now();
      if (Date.now() - started >= TRACKING_TIMEOUT_MS) {
        window.clearInterval(timer);
        setCommand((prev) => {
          if (!prev || !isPollingStatus(prev.status)) return prev;
          const next: ActiveFeedCommandMeta = {
            ...prev,
            status: 'poll_timeout',
          };
          saveCommandMeta(next, tankId);
          return next;
        });
        return;
      }
      void pollOnce(tankId, command.commandId, abortController.signal);
    }, POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
      abortController.abort();
    };
  }, [command, pollOnce, tankId]);

  const submitFeedCommand = React.useCallback(async () => {
    if (isSubmittingRef.current || isInFlight) {
      return;
    }
    isSubmittingRef.current = true;
    const idempotencyKey = generateIdempotencyKey();

    const submittingMeta: ActiveFeedCommandMeta = {
      tankId,
      commandId: '',
      idempotencyKey,
      status: 'submitting',
      reason: null,
      createdAt: null,
      expiresAt: null,
      reportedAt: null,
      receivedAt: null,
      errorMessage: null,
    };
    setCommand(submittingMeta);
    notifyCommandChange(submittingMeta, tankId);

    try {
      const created = await aquariumService.createFeedCommand(tankId, {
        idempotency_key: idempotencyKey,
        source: 'manual',
      });
      pollStartedAtRef.current = Date.now();
      const activeMeta: ActiveFeedCommandMeta = {
        tankId,
        commandId: created.command_id,
        idempotencyKey,
        status: created.status,
        reason: null,
        createdAt: created.created_at,
        expiresAt: created.expires_at,
        reportedAt: null,
        receivedAt: null,
        errorMessage: null,
      };
      setCommand(activeMeta);
      saveCommandMeta(activeMeta, tankId);
      void queryClient.invalidateQueries({ queryKey: ['tank', tankId, 'feed-commands'] });
    } catch (err) {
      const isAmbiguous = err instanceof AppApiError && err.isAmbiguous;
      const errMsg =
        err instanceof Error ? err.message : 'Không thể gửi lệnh cho ăn. Vui lòng thử lại.';
      const failedMeta: ActiveFeedCommandMeta = {
        tankId,
        commandId: '',
        idempotencyKey,
        status: isAmbiguous ? 'ambiguous_error' : 'failed',
        reason: err instanceof AppApiError ? err.code : null,
        createdAt: null,
        expiresAt: null,
        reportedAt: null,
        receivedAt: null,
        errorMessage: errMsg,
      };
      setCommand(failedMeta);
      notifyCommandChange(failedMeta, tankId);
    } finally {
      isSubmittingRef.current = false;
    }
  }, [aquariumService, isInFlight, queryClient, tankId]);

  const recheckStatus = React.useCallback(async () => {
    if (!command?.commandId) return;
    await pollOnce(tankId, command.commandId);
  }, [command?.commandId, pollOnce, tankId]);

  const resetMachine = React.useCallback(() => {
    pollStartedAtRef.current = null;
    setCommand(null);
    saveCommandMeta(null, tankId);
  }, [tankId]);

  return {
    command,
    status,
    isInFlight,
    submitFeedCommand,
    recheckStatus,
    resetMachine,
  };
}
