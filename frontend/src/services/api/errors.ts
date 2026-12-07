import { apiErrorPayloadSchema } from '@/schemas/api';

export type ApiErrorKind =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'server_error'
  | 'service_unavailable'
  | 'network_error'
  | 'timeout'
  | 'invalid_schema'
  | 'aborted';

export class AppApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly code: string;
  readonly isAmbiguous: boolean;

  constructor(options: {
    kind: ApiErrorKind;
    message: string;
    code: string;
    status?: number;
    isAmbiguous?: boolean;
  }) {
    super(options.message);
    this.name = 'AppApiError';
    this.kind = options.kind;
    this.code = options.code;
    this.status = options.status;
    this.isAmbiguous = options.isAmbiguous ?? false;
  }
}

export function mapHttpStatusToError(
  status: number,
  rawBody: unknown,
  tankId?: string,
): AppApiError {
  const parsed = apiErrorPayloadSchema.safeParse(rawBody);
  const code = parsed.success ? parsed.data.error.code : `HTTP_${status}`;
  const serverMsg = parsed.success ? parsed.data.error.message : '';

  switch (status) {
    case 400:
      return new AppApiError({
        kind: 'bad_request',
        status,
        code,
        message: serverMsg || 'Dữ liệu gửi lên không hợp lệ.',
      });
    case 401:
      return new AppApiError({
        kind: 'unauthorized',
        status,
        code,
        message: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
      });
    case 403:
      return new AppApiError({
        kind: 'forbidden',
        status,
        code,
        message: tankId
          ? `Không có quyền truy cập bể ${tankId}.`
          : 'Bạn không có quyền thực hiện thao tác này.',
      });
    case 404:
      return new AppApiError({
        kind: 'not_found',
        status,
        code,
        message: serverMsg || 'Không tìm thấy tài nguyên yêu cầu.',
      });
    case 409:
      return new AppApiError({
        kind: 'conflict',
        status,
        code,
        message:
          code === 'IDEMPOTENCY_CONFLICT'
            ? 'Yêu cầu bị xung đột mã định danh. Vui lòng kiểm tra lịch sử trước khi thử lại.'
            : serverMsg || 'Yêu cầu xung đột với trạng thái hiện tại.',
      });
    case 429:
      return new AppApiError({
        kind: 'rate_limited',
        status,
        code,
        message: 'Gửi quá nhiều yêu cầu. Vui lòng đợi một lát rồi thử lại.',
      });
    case 503:
      return new AppApiError({
        kind: 'service_unavailable',
        status,
        code,
        message:
          code === 'FEEDING_DISABLED'
            ? 'Tính năng cho ăn đang tạm tắt trên máy chủ.'
            : 'Dịch vụ tạm thời không khả dụng.',
      });
    default:
      return new AppApiError({
        kind: 'server_error',
        status,
        code,
        message: 'Máy chủ gặp sự cố. Vui lòng thử lại sau.',
      });
  }
}

export function mapFirebaseAuthErrorVi(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email hoặc mật khẩu không đúng.';
    case 'auth/invalid-email':
      return 'Địa chỉ email không hợp lệ.';
    case 'auth/too-many-requests':
      return 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau.';
    case 'auth/network-request-failed':
      return 'Lỗi kết nối mạng khi xác thực. Kiểm tra kết nối và thử lại.';
    case 'auth/user-disabled':
      return 'Tài khoản này đã bị vô hiệu hóa.';
    case 'auth/popup-closed-by-user':
      return 'Cửa sổ đăng nhập Google đã bị đóng.';
    default:
      return 'Không thể đăng nhập. Vui lòng kiểm tra thông tin và thử lại.';
  }
}
