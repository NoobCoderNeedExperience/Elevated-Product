import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRuntimeProvider } from '@/app/providers/AppContext';
import { AuthProvider } from '@/app/providers/AuthContext';
import { SelectedTankProvider } from '@/app/providers/SelectedTankContext';
import { AppRoutes } from '@/app/router/AppRouter';
import { WaterProfile } from '@/features/dashboard/WaterProfile';
import { FeedingPage } from '@/features/feeding/FeedingPage';
import { DEFAULT_REFERENCE_RANGES } from '@/lib/aquarium-status';
import type { AppConfig } from '@/lib/env';
import { MockAquariumService } from '@/services/adapters/aquarium-service';
import { buildMockLatest } from '@/services/adapters/mock-fixtures';

const testConfig: AppConfig = {
  mode: 'mock',
  apiBaseUrl: 'http://localhost:3000/api/v1',
  defaultTankId: 'tank-01',
  configuredTanks: ['tank-01', 'tank-02'],
  firebaseConfig: { apiKey: '', authDomain: '', projectId: '', appId: '' },
  enableGoogleSignIn: false,
  isFirebaseConfigured: false,
};

function renderWithProviders(
  ui: React.ReactNode,
  options?: { service?: MockAquariumService; loggedIn?: boolean; initialRoute?: string },
) {
  window.sessionStorage.clear();
  window.localStorage.clear();
  if (options?.loggedIn) {
    window.sessionStorage.setItem(
      'elevated_dev_mock_auth_user',
      JSON.stringify({
        uid: 'mock-operator-01',
        email: 'operator@elevated.local',
        displayName: 'Test Operator',
        isMockUser: true,
      }),
    );
  } else {
    window.sessionStorage.removeItem('elevated_dev_mock_auth_user');
  }

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const service = options?.service ?? new MockAquariumService('normal');

  return render(
    <MemoryRouter initialEntries={[options?.initialRoute ?? '/']}>
      <AppRuntimeProvider initialConfig={testConfig} initialService={service}>
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <SelectedTankProvider>{ui}</SelectedTankProvider>
          </AuthProvider>
        </QueryClientProvider>
      </AppRuntimeProvider>
    </MemoryRouter>,
  );
}

describe('WaterProfile component', () => {
  it('renders valid temperature and pH measurements', () => {
    const latest = buildMockLatest('tank-01', 'normal');
    render(<WaterProfile latest={latest} ranges={DEFAULT_REFERENCE_RANGES} deviceId="dev-01" />);
    expect(screen.getByText('26.2 °C')).toBeInTheDocument();
    expect(screen.getByText('7.15 pH')).toBeInTheDocument();
    expect(screen.getByText('Trong ngưỡng')).toBeInTheDocument();
  });

  it('keeps temperature visible when pH sensor has error', () => {
    const latest = buildMockLatest('tank-01', 'ph_read_timeout');
    render(<WaterProfile latest={latest} ranges={DEFAULT_REFERENCE_RANGES} deviceId="dev-01" />);
    expect(screen.getByText('26.2 °C')).toBeInTheDocument();
    expect(screen.getByText('Không có dữ liệu hợp lệ')).toBeInTheDocument();
    expect(screen.getByText('Cần kiểm tra')).toBeInTheDocument();
  });

  it('never labels stale data or offline device as stable', () => {
    const stale = buildMockLatest('tank-01', 'stale_data');
    const { rerender } = render(
      <WaterProfile latest={stale} ranges={DEFAULT_REFERENCE_RANGES} deviceId="dev-01" />,
    );
    expect(screen.queryByText('Trong ngưỡng')).not.toBeInTheDocument();
    expect(screen.getAllByText('Dữ liệu cũ').length).toBeGreaterThan(0);

    const offline = buildMockLatest('tank-01', 'device_offline');
    rerender(<WaterProfile latest={offline} ranges={DEFAULT_REFERENCE_RANGES} deviceId="dev-01" />);
    expect(screen.getByText('ESP32 ngoại tuyến')).toBeInTheDocument();
  });
});

describe('FeedingPage confirmation and duplicate prevention', () => {
  it('requires confirmation dialog naming tank and prevents duplicate submission', async () => {
    const user = userEvent.setup();
    const service = new MockAquariumService('normal');
    const spy = vi.spyOn(service, 'createFeedCommand');

    renderWithProviders(<FeedingPage />, { service, loggedIn: true });

    const feedBtn = await screen.findByRole('button', { name: /Cho cá ăn ngay/i });
    await waitFor(() => expect(feedBtn).toBeEnabled());

    await user.click(feedBtn);
    expect(screen.getByText(/Xác nhận cho cá ăn thủ công/i)).toBeInTheDocument();
    expect(screen.getAllByText('tank-01').length).toBeGreaterThan(0);

    const confirmBtn = screen.getByRole('button', { name: 'Xác nhận cho ăn' });
    await user.click(confirmBtn);

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0]?.[1].source).toBe('manual');
    expect(spy.mock.calls[0]?.[1].idempotency_key).toMatch(/^click-/);
  });

  it('shows ambiguous_error without auto-retrying on network failure', async () => {
    const user = userEvent.setup();
    const service = new MockAquariumService('ambiguous_network');
    const spy = vi.spyOn(service, 'createFeedCommand');

    renderWithProviders(<FeedingPage />, { service, loggedIn: true });

    const feedBtn = await screen.findByRole('button', { name: /Cho cá ăn ngay/i });
    await waitFor(() => expect(feedBtn).toBeEnabled());
    await user.click(feedBtn);
    await user.click(screen.getByRole('button', { name: 'Xác nhận cho ăn' }));

    await waitFor(() =>
      expect(
        screen.getAllByText(/Không rõ máy chủ đã nhận lệnh hay chưa/i).length,
      ).toBeGreaterThan(0),
    );
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('Protected routes and authorization', () => {
  it('redirects unauthenticated users to /login', async () => {
    renderWithProviders(<AppRoutes />, { loggedIn: false, initialRoute: '/' });
    expect(await screen.findByText(/Đăng nhập hệ thống quan sát bể cá/i)).toBeInTheDocument();
  });

  it('shows access denied when tank is unauthorized', async () => {
    const service = new MockAquariumService('unauthorized');
    renderWithProviders(<AppRoutes />, { service, loggedIn: true, initialRoute: '/' });
    expect(await screen.findByText(/Không có quyền truy cập bể tank-01/i)).toBeInTheDocument();
  });
});
