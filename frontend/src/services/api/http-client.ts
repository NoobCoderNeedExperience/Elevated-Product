import type { z } from 'zod';
import { AppApiError, mapHttpStatusToError } from './errors';

export interface HttpClientDeps {
  baseUrl: string;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  onAuthFailure: () => void;
  timeoutMs?: number;
}

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  signal?: AbortSignal;
  tankId?: string;
  timeoutMs?: number;
}

export class HttpClient {
  private readonly baseUrl: string;
  private readonly getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  private readonly onAuthFailure: () => void;
  private readonly defaultTimeoutMs: number;

  constructor(deps: HttpClientDeps) {
    this.baseUrl = deps.baseUrl.replace(/\/+$/, '');
    this.getIdToken = deps.getIdToken;
    this.onAuthFailure = deps.onAuthFailure;
    this.defaultTimeoutMs = deps.timeoutMs ?? 10_000;
  }

  async request<T>(options: RequestOptions<T>): Promise<T> {
    const method = options.method ?? 'GET';
    const isMutation = method === 'POST' || method === 'PUT' || method === 'DELETE';

    let token = await this.getIdToken(false);
    let response = await this.executeFetch(options, token);

    // On 401, attempt Firebase ID token refresh once
    if (response.status === 401) {
      token = await this.getIdToken(true);
      if (!token) {
        this.onAuthFailure();
        throw mapHttpStatusToError(401, null, options.tankId);
      }
      response = await this.executeFetch(options, token);
      if (response.status === 401) {
        this.onAuthFailure();
        throw mapHttpStatusToError(401, null, options.tankId);
      }
    }

    let rawJson: unknown = null;
    const text = await response.text();
    if (text) {
      try {
        rawJson = JSON.parse(text);
      } catch {
        if (response.ok) {
          throw new AppApiError({
            kind: 'invalid_schema',
            code: 'INVALID_JSON',
            message: 'Phản hồi từ máy chủ không đúng định dạng JSON.',
            isAmbiguous: isMutation,
          });
        }
      }
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, rawJson, options.tankId);
    }

    const parsed = options.schema.safeParse(rawJson);
    if (!parsed.success) {
      throw new AppApiError({
        kind: 'invalid_schema',
        code: 'INVALID_RESPONSE_SCHEMA',
        message: 'Dữ liệu từ máy chủ không khớp với schema hợp đồng.',
        isAmbiguous: isMutation,
      });
    }

    return parsed.data;
  }

  private async executeFetch<T>(
    options: RequestOptions<T>,
    token: string | null,
  ): Promise<Response> {
    const method = options.method ?? 'GET';
    const isMutation = method === 'POST' || method === 'PUT' || method === 'DELETE';
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        clearTimeout(timer);
        throw new AppApiError({
          kind: 'aborted',
          code: 'REQUEST_ABORTED',
          message: 'Yêu cầu đã bị hủy.',
        });
      }
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      return await fetch(`${this.baseUrl}${options.path}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) {
        throw new AppApiError({
          kind: 'timeout',
          code: 'REQUEST_TIMEOUT',
          message: isMutation
            ? 'Không rõ máy chủ đã nhận lệnh hay chưa. Kiểm tra lịch sử trước khi gửi lại.'
            : 'Yêu cầu quá thời gian chờ. Vui lòng thử lại.',
          isAmbiguous: isMutation,
        });
      }
      if (options.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new AppApiError({
          kind: 'aborted',
          code: 'REQUEST_ABORTED',
          message: 'Yêu cầu đã bị hủy.',
        });
      }
      throw new AppApiError({
        kind: 'network_error',
        code: 'NETWORK_ERROR',
        message: isMutation
          ? 'Không rõ máy chủ đã nhận lệnh hay chưa. Kiểm tra lịch sử trước khi gửi lại.'
          : 'Không thể kết nối đến máy chủ API.',
        isAmbiguous: isMutation,
      });
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}
