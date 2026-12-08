import { AlertTriangle, FlaskConical, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export function MockModeBanner() {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900"
    >
      <FlaskConical className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
      <span>Chế độ dữ liệu mô phỏng — không kết nối thiết bị thật</span>
    </div>
  );
}

export interface ConnectionBannerProps {
  deviceOnline: boolean;
  isError?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
}

export function ConnectionBanner({
  deviceOnline,
  isError,
  errorMessage,
  onRetry,
}: ConnectionBannerProps) {
  if (isError) {
    return (
      <div
        role="alert"
        className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
          <span>{errorMessage || 'Không thể tải dữ liệu từ máy chủ. Vui lòng thử lại.'}</span>
        </div>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry} className="shrink-0">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Thử lại
          </Button>
        )}
      </div>
    );
  }

  if (!deviceOnline) {
    return (
      <div
        role="status"
        className="flex items-start gap-2.5 rounded-lg border border-slate-300 bg-slate-100 px-4 py-3 text-sm text-slate-800"
      >
        <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
        <div>
          <p className="font-medium">Thiết bị ngoại tuyến. Không thể gửi lệnh cho ăn.</p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Backend chưa nhận được dữ liệu mới từ ESP32 trong 45 giây gần nhất.
          </p>
        </div>
      </div>
    );
  }

  return null;
}
