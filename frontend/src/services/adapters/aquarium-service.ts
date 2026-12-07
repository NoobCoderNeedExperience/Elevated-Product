import {
  alertsResponseSchema,
  createFeedCommandResponseSchema,
  feedCommandStatusResponseSchema,
  feedCommandsPageResponseSchema,
  feedingScheduleResponseSchema,
  latestTankResponseSchema,
  readingsPageResponseSchema,
} from '@/schemas/api';
import { AppApiError } from '@/services/api/errors';
import type { HttpClient } from '@/services/api/http-client';
import type {
  AlertsResponse,
  CreateFeedCommandResponse,
  FeedCommandRecord,
  FeedCommandStatusResponse,
  FeedCommandsPageResponse,
  FeedingSchedule,
  LatestTankResponse,
  MockScenarioId,
  ReadingsPageResponse,
} from '@/types/aquarium';
import {
  buildMockAlerts,
  buildMockFeedCommands,
  buildMockLatest,
  buildMockReadings,
  buildMockSchedule,
  getTargetTerminalStatusForScenario,
} from './mock-fixtures';

export interface ReadingsQueryParams {
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
}

export interface AquariumDataService {
  getLatest(tankId: string, signal?: AbortSignal): Promise<LatestTankResponse>;
  getReadings(
    tankId: string,
    params: ReadingsQueryParams,
    signal?: AbortSignal,
  ): Promise<ReadingsPageResponse>;
  getAlerts(tankId: string, signal?: AbortSignal): Promise<AlertsResponse>;
  createFeedCommand(
    tankId: string,
    payload: { idempotency_key: string; source: 'manual' },
    signal?: AbortSignal,
  ): Promise<CreateFeedCommandResponse>;
  getFeedCommand(
    tankId: string,
    commandId: string,
    signal?: AbortSignal,
  ): Promise<FeedCommandStatusResponse>;
  listFeedCommands(
    tankId: string,
    params: ReadingsQueryParams,
    signal?: AbortSignal,
  ): Promise<FeedCommandsPageResponse>;
  getFeedingSchedule(tankId: string, signal?: AbortSignal): Promise<FeedingSchedule>;
  putFeedingSchedule(
    tankId: string,
    schedule: Omit<FeedingSchedule, 'updated_at'> & { schedule_id: string },
    signal?: AbortSignal,
  ): Promise<FeedingSchedule>;
}

export class LiveAquariumService implements AquariumDataService {
  constructor(private readonly http: HttpClient) {}

  getLatest(tankId: string, signal?: AbortSignal): Promise<LatestTankResponse> {
    return this.http.request({
      path: `/tanks/${encodeURIComponent(tankId)}/latest`,
      schema: latestTankResponseSchema,
      signal,
      tankId,
    });
  }

  getReadings(
    tankId: string,
    params: ReadingsQueryParams,
    signal?: AbortSignal,
  ): Promise<ReadingsPageResponse> {
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.cursor) qs.set('cursor', params.cursor);
    const query = qs.toString();
    return this.http.request({
      path: `/tanks/${encodeURIComponent(tankId)}/readings${query ? `?${query}` : ''}`,
      schema: readingsPageResponseSchema,
      signal,
      tankId,
    });
  }

  getAlerts(tankId: string, signal?: AbortSignal): Promise<AlertsResponse> {
    return this.http.request({
      path: `/tanks/${encodeURIComponent(tankId)}/alerts`,
      schema: alertsResponseSchema,
      signal,
      tankId,
    });
  }

  createFeedCommand(
    tankId: string,
    payload: { idempotency_key: string; source: 'manual' },
    signal?: AbortSignal,
  ): Promise<CreateFeedCommandResponse> {
    return this.http.request({
      method: 'POST',
      path: `/tanks/${encodeURIComponent(tankId)}/feed-commands`,
      body: payload,
      schema: createFeedCommandResponseSchema,
      signal,
      tankId,
    });
  }

  getFeedCommand(
    tankId: string,
    commandId: string,
    signal?: AbortSignal,
  ): Promise<FeedCommandStatusResponse> {
    return this.http.request({
      path: `/tanks/${encodeURIComponent(tankId)}/feed-commands/${encodeURIComponent(commandId)}`,
      schema: feedCommandStatusResponseSchema,
      signal,
      tankId,
    });
  }

  listFeedCommands(
    tankId: string,
    params: ReadingsQueryParams,
    signal?: AbortSignal,
  ): Promise<FeedCommandsPageResponse> {
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.cursor) qs.set('cursor', params.cursor);
    const query = qs.toString();
    return this.http.request({
      path: `/tanks/${encodeURIComponent(tankId)}/feed-commands${query ? `?${query}` : ''}`,
      schema: feedCommandsPageResponseSchema,
      signal,
      tankId,
    });
  }

  getFeedingSchedule(tankId: string, signal?: AbortSignal): Promise<FeedingSchedule> {
    return this.http.request({
      path: `/tanks/${encodeURIComponent(tankId)}/feeding-schedule`,
      schema: feedingScheduleResponseSchema,
      signal,
      tankId,
    });
  }

  putFeedingSchedule(
    tankId: string,
    schedule: Omit<FeedingSchedule, 'updated_at'> & { schedule_id: string },
    signal?: AbortSignal,
  ): Promise<FeedingSchedule> {
    return this.http.request({
      method: 'PUT',
      path: `/tanks/${encodeURIComponent(tankId)}/feeding-schedule`,
      body: schedule,
      schema: feedingScheduleResponseSchema,
      signal,
      tankId,
    });
  }
}

export class MockAquariumService implements AquariumDataService {
  private scenario: MockScenarioId = 'normal';
  private commandsByTank = new Map<string, FeedCommandRecord[]>();
  private scheduleByTank = new Map<string, FeedingSchedule>();
  private commandPollCounts = new Map<string, number>();

  constructor(initialScenario: MockScenarioId = 'normal') {
    this.scenario = initialScenario;
  }

  setScenario(scenario: MockScenarioId): void {
    this.scenario = scenario;
  }

  getScenario(): MockScenarioId {
    return this.scenario;
  }

  private assertAuthorized(tankId: string): void {
    if (this.scenario === 'unauthorized' || tankId === 'tank-unauthorized') {
      throw new AppApiError({
        kind: 'forbidden',
        status: 403,
        code: 'FORBIDDEN',
        message: `Không có quyền truy cập bể ${tankId}.`,
      });
    }
  }

  async getLatest(tankId: string): Promise<LatestTankResponse> {
    this.assertAuthorized(tankId);
    return buildMockLatest(tankId, this.scenario);
  }

  async getReadings(tankId: string): Promise<ReadingsPageResponse> {
    this.assertAuthorized(tankId);
    return {
      items: buildMockReadings(this.scenario),
      next_cursor: null,
    };
  }

  async getAlerts(tankId: string): Promise<AlertsResponse> {
    this.assertAuthorized(tankId);
    return {
      items: buildMockAlerts(tankId, this.scenario),
    };
  }

  async createFeedCommand(
    tankId: string,
    payload: { idempotency_key: string; source: 'manual' },
  ): Promise<CreateFeedCommandResponse> {
    this.assertAuthorized(tankId);
    if (this.scenario === 'ambiguous_network') {
      throw new AppApiError({
        kind: 'network_error',
        code: 'NETWORK_ERROR',
        message: 'Không rõ máy chủ đã nhận lệnh hay chưa. Kiểm tra lịch sử trước khi gửi lại.',
        isAmbiguous: true,
      });
    }

    const existingList = this.commandsByTank.get(tankId) ?? buildMockFeedCommands(tankId);
    const existing = existingList.find((c) => c.idempotency_key === payload.idempotency_key);
    if (existing) {
      return {
        command_id: existing.command_id,
        status: existing.status,
        created_at: existing.created_at,
        expires_at: existing.expires_at,
      };
    }

    const nowMs = Date.now();
    const commandId = `feed-${Math.random().toString(36).slice(2, 8)}`;
    const created: FeedCommandRecord = {
      schema_version: 1,
      command_id: commandId,
      device_id: 'dev-01',
      tank_id: tankId,
      type: 'feed_once',
      source: payload.source,
      idempotency_key: payload.idempotency_key,
      status: 'pending',
      reason: null,
      created_at: new Date(nowMs).toISOString(),
      expires_at: new Date(nowMs + 10_000).toISOString(),
      reported_at: null,
      received_at: null,
    };

    this.commandsByTank.set(tankId, [created, ...existingList]);
    this.commandPollCounts.set(commandId, 0);

    return {
      command_id: created.command_id,
      status: created.status,
      created_at: created.created_at,
      expires_at: created.expires_at,
    };
  }

  async getFeedCommand(tankId: string, commandId: string): Promise<FeedCommandStatusResponse> {
    this.assertAuthorized(tankId);
    const list = this.commandsByTank.get(tankId) ?? buildMockFeedCommands(tankId);
    const cmd = list.find((c) => c.command_id === commandId);
    if (!cmd) {
      throw new AppApiError({
        kind: 'not_found',
        status: 404,
        code: 'COMMAND_NOT_FOUND',
        message: 'Không tìm thấy lệnh cho ăn.',
      });
    }

    if (cmd.status === 'pending' || cmd.status === 'accepted') {
      const polls = (this.commandPollCounts.get(commandId) ?? 0) + 1;
      this.commandPollCounts.set(commandId, polls);
      const nowIso = new Date().toISOString();

      if (polls === 1) {
        cmd.status = 'accepted';
        cmd.reported_at = nowIso;
        cmd.received_at = nowIso;
      } else {
        const terminal = getTargetTerminalStatusForScenario(this.scenario);
        cmd.status = terminal.status;
        cmd.reason = terminal.reason;
        cmd.reported_at = nowIso;
        cmd.received_at = nowIso;
      }
    }

    return {
      command_id: cmd.command_id,
      status: cmd.status,
      reason: cmd.reason,
      created_at: cmd.created_at,
      reported_at: cmd.reported_at,
      received_at: cmd.received_at,
    };
  }

  async listFeedCommands(tankId: string): Promise<FeedCommandsPageResponse> {
    this.assertAuthorized(tankId);
    const items = this.commandsByTank.get(tankId) ?? buildMockFeedCommands(tankId);
    this.commandsByTank.set(tankId, items);
    return {
      items,
      next_cursor: null,
    };
  }

  async getFeedingSchedule(tankId: string): Promise<FeedingSchedule> {
    this.assertAuthorized(tankId);
    const existing = this.scheduleByTank.get(tankId) ?? buildMockSchedule();
    this.scheduleByTank.set(tankId, existing);
    return existing;
  }

  async putFeedingSchedule(
    tankId: string,
    schedule: Omit<FeedingSchedule, 'updated_at'> & { schedule_id: string },
  ): Promise<FeedingSchedule> {
    this.assertAuthorized(tankId);
    const saved: FeedingSchedule = {
      ...schedule,
      updated_at: new Date().toISOString(),
    };
    this.scheduleByTank.set(tankId, saved);
    return saved;
  }
}
