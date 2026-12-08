import { expect, test, type Page } from '@playwright/test';

const BACKEND_URL = 'http://127.0.0.1:3001/api/v1';
const DEVICE_TOKEN = 'dev-local-secret-token';

async function loginEmulator(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL('/');
}

async function sendDeviceTelemetry(
  request: Page['request'],
  payload: Record<string, unknown>,
) {
  const res = await request.post(`${BACKEND_URL}/devices/dev-01/readings`, {
    headers: {
      Authorization: `Bearer ${DEVICE_TOKEN}`,
      'Content-Type': 'application/json',
    },
    data: payload,
  });
  expect([200, 201]).toContain(res.status());
}

test.describe('Real Backend + Firebase Emulator Integration', () => {
  test('1. Auth, token attachment, cross-tank denial, and account switch isolation', async ({
    page,
  }) => {
    await loginEmulator(page, 'admin1@elevated.local', 'Pass123456!');
    await expect(page.getByText('Môi trường nước')).toBeVisible();

    // Switch to tank-02 (unauthorized for admin1)
    await page.getByLabel('Chọn bể cá').selectOption('tank-02');
    await expect(page.getByText(/Không có quyền truy cập bể tank-02/i)).toBeVisible();

    // Logout & switch to admin2 (authorized for tank-02, NOT tank-01)
    await page.getByRole('button', { name: 'Đăng xuất' }).click();
    await expect(page).toHaveURL('/login');

    await loginEmulator(page, 'admin2@elevated.local', 'Pass123456!');
    await expect(page.getByText(/Không có quyền truy cập bể tank-01/i)).toBeVisible();

    await page.getByLabel('Chọn bể cá').selectOption('tank-02');
    await expect(page.getByText('Môi trường nước')).toBeVisible();
  });

  test('2. Simulated ESP32 telemetry -> Backend -> RTDB -> Frontend (valid & partial pH error)', async ({
    page,
    request,
  }) => {
    await loginEmulator(page, 'admin1@elevated.local', 'Pass123456!');

    const nowIso = new Date().toISOString();
    await sendDeviceTelemetry(request, {
      schema_version: 1,
      message_id: `integ-ok-${Date.now()}`,
      device_id: 'dev-01',
      tank_id: 'tank-01',
      uptime_ms: 50000,
      measured_at: nowIso,
      temperature: { value: 25.8, unit: 'degC', status: 'ok', error_code: null },
      ph: { value: 7.2, unit: 'pH', status: 'ok', error_code: null, calibration_id: 'ph-cal-01' },
    });

    await page.reload();
    await expect(page.getByText('25.8 °C')).toBeVisible();
    await expect(page.getByText('7.20 pH')).toBeVisible();
    await expect(page.getByText('Trong ngưỡng')).toBeVisible();

    // Now inject partial pH sensor error
    await sendDeviceTelemetry(request, {
      schema_version: 1,
      message_id: `integ-ph-err-${Date.now()}`,
      device_id: 'dev-01',
      tank_id: 'tank-01',
      uptime_ms: 65000,
      measured_at: new Date().toISOString(),
      temperature: { value: 26.4, unit: 'degC', status: 'ok', error_code: null },
      ph: {
        value: null,
        unit: 'pH',
        status: 'error',
        error_code: 'READ_TIMEOUT',
        calibration_id: 'ph-cal-01',
      },
    });

    await page.reload();
    await expect(page.getByText('26.4 °C')).toBeVisible();
    await expect(page.getByText('Không có dữ liệu hợp lệ')).toBeVisible();
  });

  test('3. Real feeding command lifecycle: Frontend POST -> RTDB -> ESP32 poll -> Accepted -> Completed', async ({
    page,
    request,
  }) => {
    await loginEmulator(page, 'admin1@elevated.local', 'Pass123456!');
    await page.getByRole('link', { name: 'Cho cá ăn' }).click();
    await expect(page).toHaveURL('/feeding');

    await page.getByRole('button', { name: /Cho cá ăn ngay/i }).click();
    await page.getByRole('button', { name: 'Xác nhận cho ăn' }).click();

    await expect(page.getByText('Đang chờ thiết bị phản hồi.').first()).toBeVisible({
      timeout: 5000,
    });

    // Simulated ESP32 polls pending commands
    const pendingRes = await request.get(`${BACKEND_URL}/devices/dev-01/feed-commands/pending`, {
      headers: { Authorization: `Bearer ${DEVICE_TOKEN}` },
    });
    expect(pendingRes.status()).toBe(200);
    const pendingJson = (await pendingRes.json()) as {
      items: Array<{ command_id: string }>;
    };
    expect(pendingJson.items.length).toBeGreaterThan(0);
    const commandId = pendingJson.items[0]!.command_id;

    // Simulated ESP32 reports accepted
    const accRes = await request.post(
      `${BACKEND_URL}/devices/dev-01/feed-commands/${commandId}/events`,
      {
        headers: {
          Authorization: `Bearer ${DEVICE_TOKEN}`,
          'Content-Type': 'application/json',
        },
        data: {
          event_id: `evt-acc-${Date.now()}`,
          status: 'accepted',
          reason: null,
          reported_at: new Date().toISOString(),
          uptime_ms: 80000,
        },
      },
    );
    expect([200, 201]).toContain(accRes.status());

    // Simulated ESP32 reports completed
    const compRes = await request.post(
      `${BACKEND_URL}/devices/dev-01/feed-commands/${commandId}/events`,
      {
        headers: {
          Authorization: `Bearer ${DEVICE_TOKEN}`,
          'Content-Type': 'application/json',
        },
        data: {
          event_id: `evt-comp-${Date.now()}`,
          status: 'completed',
          reason: null,
          reported_at: new Date().toISOString(),
          uptime_ms: 82000,
        },
      },
    );
    expect([200, 201]).toContain(compRes.status());

    // Frontend 2s polling picks up completed
    await expect(page.getByText('Chu trình servo đã hoàn tất.').first()).toBeVisible({
      timeout: 8000,
    });
  });

  test('4. Real schedule persistence across reload', async ({ page }) => {
    await loginEmulator(page, 'admin1@elevated.local', 'Pass123456!');
    await page.getByRole('link', { name: 'Lịch cho ăn' }).click();
    await expect(page).toHaveURL('/schedules');

    await page.getByLabel('Thêm khung giờ mới').fill('12:30');
    await page.getByRole('button', { name: 'Thêm giờ' }).click();
    await page.getByRole('button', { name: 'Lưu lịch cho ăn' }).click();
    await expect(page.getByText('Đã lưu lịch cho ăn thành công.')).toBeVisible();

    await page.reload();
    await expect(page.getByText('12:30')).toBeVisible();
  });
});
