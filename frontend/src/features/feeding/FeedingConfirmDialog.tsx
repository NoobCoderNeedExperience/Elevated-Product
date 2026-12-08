import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';

export interface FeedingConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tankId: string;
  isSubmitting: boolean;
  onConfirm: () => void;
}

export function FeedingConfirmDialog({
  open,
  onOpenChange,
  tankId,
  isSubmitting,
  onConfirm,
}: FeedingConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Xác nhận cho cá ăn thủ công</DialogTitle>
          <DialogDescription>
            Bạn sắp gửi một lệnh cho ăn ngay tới bể{' '}
            <span className="font-measurement font-semibold text-[var(--text-primary)]">
              {tankId}
            </span>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]">
          <p>
            • ESP32 sẽ kiểm tra nhiệt độ tại chỗ (24–28 °C) và thời gian giãn cách tối thiểu 5 phút
            trước khi chạy servo.
          </p>
          <p>
            • Trạng thái hoàn tất xác nhận chu trình servo đã chạy, không đo lượng thức ăn thực tế
            rơi xuống bể.
          </p>
        </div>

        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Hủy
          </Button>
          <Button
            variant="primary"
            onClick={onConfirm}
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Đang gửi lệnh...' : 'Xác nhận cho ăn'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
