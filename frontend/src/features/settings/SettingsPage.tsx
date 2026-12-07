import { CheckCircle2, FlaskConical, LogOut } from 'lucide-react';
import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppRuntime } from '@/app/providers/app-runtime-context';
import { useAuth } from '@/app/providers/auth-context';
import { useSelectedTank } from '@/app/providers/selected-tank-context';
import { Button } from '@/components/ui/Button';
import { useTankReadings } from '@/hooks/useAquariumQueries';
import { MOCK_SCENARIO_OPTIONS } from '@/services/adapters/mock-fixtures';
import type { MockScenarioId } from '@/types/aquarium';

export function SettingsPage() {
  const { config, mockScenario, setMockScenario } = useAppRuntime();
  const { user, logout } = useAuth();
  const {
    selectedTankId,
    availableTanks,
    setSelectedTankId,
    addConfiguredTank,
    referenceRanges,
    setReferenceRanges,
    resetReferenceRanges,
  } = useSelectedTank();
  const navigate = useNavigate();

  const readingsQuery = useTankReadings(selectedTankId, { limit: 1 });
  const detectedDeviceId = readingsQuery.data?.items[0]?.device_id ?? null;

  const [tempMin, setTempMin] = React.useState(String(referenceRanges.tempMin));
  const [tempMax, setTempMax] = React.useState(String(referenceRanges.tempMax));
  const [phMin, setPhMin] = React.useState(String(referenceRanges.phMin));
  const [phMax, setPhMax] = React.useState(String(referenceRanges.phMax));
  const [rangeError, setRangeError] = React.useState<string | null>(null);
  const [rangeSaved, setRangeSaved] = React.useState(false);

  const [newTankInput, setNewTankInput] = React.useState('');

  React.useEffect(() => {
    setTempMin(String(referenceRanges.tempMin));
    setTempMax(String(referenceRanges.tempMax));
    setPhMin(String(referenceRanges.phMin));
    setPhMax(String(referenceRanges.phMax));
  }, [referenceRanges]);

  const handleSaveRanges = (e: React.FormEvent) => {
    e.preventDefault();
    setRangeError(null);
    setRangeSaved(false);

    const tMin = Number(tempMin);
    const tMax = Number(tempMax);
    const pMin = Number(phMin);
    const pMax = Number(phMax);

    if (
      !Number.isFinite(tMin) ||
      !Number.isFinite(tMax) ||
      !Number.isFinite(pMin) ||
      !Number.isFinite(pMax)
    ) {
      setRangeError('Vui lòng nhập đầy đủ các giá trị số hợp lệ.');
      return;
    }
    if (tMin >= tMax || tMin < 0 || tMax > 50) {
      setRangeError('Ngưỡng nhiệt độ phải thỏa mãn 0 ≤ Min < Max ≤ 50 °C.');
      return;
    }
    if (pMin >= pMax || pMin < 0 || pMax > 14) {
      setRangeError('Ngưỡng pH phải thỏa mãn 0 ≤ Min < Max ≤ 14.');
      return;
    }

    setReferenceRanges({ tempMin: tMin, tempMax: tMax, phMin: pMin, phMax: pMax });
    setRangeSaved(true);
  };

  const handleAddTank = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTankInput.trim();
    if (!trimmed) return;
    addConfiguredTank(trimmed);
    setSelectedTankId(trimmed);
    setNewTankInput('');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-bold text-[var(--text-primary)]">Cài đặt</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Quản lý tài khoản, mã bể cá và ngưỡng tham chiếu hiển thị.
        </p>
      </div>

      {/* Account section */}
      <section className="rounded-xl border border-[var(--border-default)] bg-white p-5 space-y-4">
        <h2 className="font-heading text-base font-semibold text-[var(--text-primary)]">
          Tài khoản
        </h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-medium text-[var(--text-primary)]">
              {user?.email ?? 'Không rõ email'}
            </div>
            <div className="font-measurement text-xs text-[var(--text-muted)]">
              UID: {user?.uid ?? '—'} · Chế độ: {config.mode}
            </div>
          </div>
          <Button variant="secondary" onClick={handleLogout}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Đăng xuất
          </Button>
        </div>
      </section>

      {/* Tank & Device section */}
      <section className="rounded-xl border border-[var(--border-default)] bg-white p-5 space-y-4">
        <h2 className="font-heading text-base font-semibold text-[var(--text-primary)]">
          Bể cá & Thiết bị
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="text-xs text-[var(--text-muted)]">Mã bể đang chọn</div>
            <div className="mt-1 font-measurement text-sm font-semibold text-[var(--text-primary)]">
              {selectedTankId}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">Thiết bị ESP32 ghi nhận</div>
            <div className="mt-1 font-measurement text-sm font-semibold text-[var(--text-primary)]">
              {detectedDeviceId ?? 'Chưa có thông tin thiết bị'}
            </div>
          </div>
        </div>

        <form onSubmit={handleAddTank} className="flex flex-wrap items-center gap-2 pt-2">
          <label htmlFor="add-tank-id" className="sr-only">
            Thêm mã bể cấu hình
          </label>
          <input
            id="add-tank-id"
            type="text"
            value={newTankInput}
            onChange={(e) => setNewTankInput(e.target.value)}
            placeholder="Ví dụ: tank-02"
            className="min-h-[44px] rounded-lg border border-[var(--border-default)] bg-white px-3 py-2 font-measurement text-sm text-[var(--text-primary)]"
          />
          <Button type="submit" variant="secondary">
            Chuyển / Thêm mã bể
          </Button>
          <span className="text-xs text-[var(--text-muted)]">
            Danh sách hiện có: {availableTanks.join(', ')}
          </span>
        </form>
      </section>

      {/* Reference Ranges */}
      <section className="rounded-xl border border-[var(--border-default)] bg-white p-5 space-y-4">
        <div>
          <h2 className="font-heading text-base font-semibold text-[var(--text-primary)]">
            Ngưỡng tham chiếu hiển thị
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Các giá trị này chỉ lưu cục bộ trên trình duyệt (localStorage) để đánh dấu vùng tham
            chiếu trên giao diện, <strong>không làm thay đổi ngưỡng an toàn 24–28 °C trên ESP32</strong>.
          </p>
        </div>

        <form onSubmit={handleSaveRanges} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="temp-min" className="block text-xs font-medium text-[var(--text-secondary)]">
                Nhiệt độ tối thiểu (°C)
              </label>
              <input
                id="temp-min"
                type="number"
                step="0.1"
                value={tempMin}
                onChange={(e) => setTempMin(e.target.value)}
                className="mt-1 block w-full min-h-[44px] rounded-lg border border-[var(--border-default)] px-3 py-2 font-measurement text-sm"
              />
            </div>
            <div>
              <label htmlFor="temp-max" className="block text-xs font-medium text-[var(--text-secondary)]">
                Nhiệt độ tối đa (°C)
              </label>
              <input
                id="temp-max"
                type="number"
                step="0.1"
                value={tempMax}
                onChange={(e) => setTempMax(e.target.value)}
                className="mt-1 block w-full min-h-[44px] rounded-lg border border-[var(--border-default)] px-3 py-2 font-measurement text-sm"
              />
            </div>
            <div>
              <label htmlFor="ph-min" className="block text-xs font-medium text-[var(--text-secondary)]">
                Độ pH tối thiểu
              </label>
              <input
                id="ph-min"
                type="number"
                step="0.1"
                value={phMin}
                onChange={(e) => setPhMin(e.target.value)}
                className="mt-1 block w-full min-h-[44px] rounded-lg border border-[var(--border-default)] px-3 py-2 font-measurement text-sm"
              />
            </div>
            <div>
              <label htmlFor="ph-max" className="block text-xs font-medium text-[var(--text-secondary)]">
                Độ pH tối đa
              </label>
              <input
                id="ph-max"
                type="number"
                step="0.1"
                value={phMax}
                onChange={(e) => setPhMax(e.target.value)}
                className="mt-1 block w-full min-h-[44px] rounded-lg border border-[var(--border-default)] px-3 py-2 font-measurement text-sm"
              />
            </div>
          </div>

          {rangeError && (
            <div role="alert" className="text-xs font-medium text-[#DC2626]">
              {rangeError}
            </div>
          )}

          {rangeSaved && (
            <div role="status" className="flex items-center gap-1.5 text-xs font-medium text-[#16A34A]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Đã lưu ngưỡng tham chiếu cục bộ.</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary">
              Lưu ngưỡng hiển thị
            </Button>
            <Button type="button" variant="secondary" onClick={resetReferenceRanges}>
              Khôi phục mặc định (24–28 °C / 6.5–7.5)
            </Button>
          </div>
        </form>
      </section>

      {/* Development-only Mock Scenario Controls */}
      {config.mode === 'mock' && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-amber-800" aria-hidden="true" />
            <h2 className="font-heading text-base font-semibold text-amber-950">
              Kịch bản mô phỏng (chỉ dành cho phát triển)
            </h2>
          </div>
          <p className="text-xs text-amber-900">
            Chọn trạng thái dữ liệu giả lập để kiểm thử giao diện mà không cần thiết bị thật.
          </p>
          <div>
            <label htmlFor="mock-scenario-select" className="sr-only">
              Chọn kịch bản mô phỏng
            </label>
            <select
              id="mock-scenario-select"
              value={mockScenario}
              onChange={(e) => setMockScenario(e.target.value as MockScenarioId)}
              className="min-h-[44px] w-full max-w-md rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-[var(--text-primary)]"
            >
              {MOCK_SCENARIO_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </section>
      )}
    </div>
  );
}
