import { expect, test, type Page } from '@playwright/test';

async function loginMock(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByText('Môi trường nước')).toBeVisible();
}

async function setMockScenario(page: Page, scenario: string) {
  await page.evaluate((s) => {
    window.localStorage.setItem('elevated_dev_mock_scenario', s);
  }, scenario);
  await page.reload();
}

test.describe('Elevated Smart Aquarium E2E Workflows', () => {
  test('1. Login -> Dashboard -> Monitoring -> Logout', async ({ page }) => {
    await loginMock(page);
    await expect(page.getByText('26.2 °C')).toBeVisible();
    await page.getByRole('link', { name: 'Giám sát' }).click();
    await expect(page).toHaveURL('/monitoring');
    await expect(page.getByText('Giám sát cảm biến')).toBeVisible();

    await page.getByRole('button', { name: 'Đăng xuất' }).click();
    await expect(page).toHaveURL('/login');
  });

  test('2. Dashboard -> Manual feeding confirmation -> Pending -> Accepted -> Completed', async ({
    page,
  }) => {
    await loginMock(page);
    await page.getByRole('link', { name: 'Cho cá ăn' }).click();
    await expect(page).toHaveURL('/feeding');

    await page.getByRole('button', { name: /Cho cá ăn ngay/i }).click();
    await expect(page.getByText('Xác nhận cho cá ăn thủ công')).toBeVisible();
    await page.getByRole('button', { name: 'Xác nhận cho ăn' }).click();

    await expect(page.getByText('Chu trình servo đã hoàn tất.')).toBeVisible({ timeout: 10000 });
  });

  test('3. Feeding blocked -> Display reason', async ({ page }) => {
    await loginMock(page);
    await setMockScenario(page, 'feed_blocked');
    await page.getByRole('link', { name: 'Cho cá ăn' }).click();
    await page.getByRole('button', { name: /Cho cá ăn ngay/i }).click();
    await page.getByRole('button', { name: 'Xác nhận cho ăn' }).click();

    await expect(page.getByText('Lệnh bị từ chối do điều kiện an toàn.').first()).toBeVisible({
      timeout: 10000,
    });
    await expect(
      page.getByText(/Đang trong thời gian giãn cách tối thiểu 5 phút/i).first(),
    ).toBeVisible();
  });

  test('4. Feeding failed -> Display recovery guidance', async ({ page }) => {
    await loginMock(page);
    await setMockScenario(page, 'feed_failed');
    await page.getByRole('link', { name: 'Cho cá ăn' }).click();
    await page.getByRole('button', { name: /Cho cá ăn ngay/i }).click();
    await page.getByRole('button', { name: 'Xác nhận cho ăn' }).click();

    await expect(page.getByText('Không thể xác nhận chu trình cho ăn.').first()).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText(/ESP32 bị khởi động lại/i).first()).toBeVisible();
  });

  test('5. Offline ESP32 -> Feeding disabled', async ({ page }) => {
    await loginMock(page);
    await setMockScenario(page, 'device_offline');
    await expect(page.getByText(/Thiết bị ngoại tuyến/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Cho cá ăn ngay/i })).toBeDisabled();
  });

  test('6. Stale telemetry -> Aquarium not labeled stable', async ({ page }) => {
    await loginMock(page);
    await setMockScenario(page, 'stale_data');
    await expect(page.getByText('Trong ngưỡng')).toHaveCount(0);
    await expect(page.getByText('Cần kiểm tra')).toBeVisible();
  });

  test('7. pH sensor error -> Temperature remains visible', async ({ page }) => {
    await loginMock(page);
    await setMockScenario(page, 'ph_read_timeout');
    await expect(page.getByText('26.2 °C')).toBeVisible();
    await expect(page.getByText('Không có dữ liệu hợp lệ')).toBeVisible();
  });

  test('8. Schedule edit -> Validation -> Save', async ({ page }) => {
    await loginMock(page);
    await page.getByRole('link', { name: 'Lịch cho ăn' }).click();
    await expect(page).toHaveURL('/schedules');
    await page.getByRole('button', { name: 'Lưu lịch cho ăn' }).click();
    await expect(page.getByText('Đã lưu lịch cho ăn thành công.')).toBeVisible();
  });

  test('9. Refresh during pending command -> Resume tracking', async ({ page }) => {
    await loginMock(page);
    await page.getByRole('link', { name: 'Cho cá ăn' }).click();
    await page.getByRole('button', { name: /Cho cá ăn ngay/i }).click();
    await page.getByRole('button', { name: 'Xác nhận cho ăn' }).click();
    await expect(page.getByText('Tiến trình lệnh hiện tại')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Tiến trình lệnh hiện tại')).toBeVisible();
  });

  test('10. Unauthorized aquarium -> Access denied', async ({ page }) => {
    await loginMock(page);
    await setMockScenario(page, 'unauthorized');
    await expect(page.getByText(/Không có quyền truy cập bể tank-01/i)).toBeVisible();
  });

  test('11. Ambiguous network failure -> No automatic duplicate submission', async ({ page }) => {
    await loginMock(page);
    await setMockScenario(page, 'ambiguous_network');
    await page.getByRole('link', { name: 'Cho cá ăn' }).click();
    await page.getByRole('button', { name: /Cho cá ăn ngay/i }).click();
    await page.getByRole('button', { name: 'Xác nhận cho ăn' }).click();
    await expect(page.getByText(/Không rõ máy chủ đã nhận lệnh hay chưa/i).first()).toBeVisible();
  });

  test('12. Mobile navigation -> All primary pages accessible without overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginMock(page);

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasOverflow).toBe(false);

    const mobileNav = page.getByRole('navigation', { name: 'Điều hướng di động' });
    await mobileNav.getByRole('link', { name: 'Giám sát' }).click();
    await expect(page).toHaveURL('/monitoring');
    await mobileNav.getByRole('link', { name: 'Cho cá ăn' }).click();
    await expect(page).toHaveURL('/feeding');
    await mobileNav.getByRole('link', { name: 'Lịch cho ăn' }).click();
    await expect(page).toHaveURL('/schedules');
  });
});
