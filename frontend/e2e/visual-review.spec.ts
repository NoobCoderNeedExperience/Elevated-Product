import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR =
  '/Users/quanmapne/.gemini/antigravity/brain/80bdc454-034c-40e6-a4b1-7bb4e31d08eb/screenshots';

test.describe('Visual Review Captures', () => {
  test('capture desktop, laptop, tablet, and mobile views', async ({ page }) => {
    // 1. Login 1440px
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Đăng nhập' })).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/01-login-1440.png`, fullPage: true });

    // Sign in
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByText('26.2 °C')).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/02-dashboard-1440.png`, fullPage: true });

    // Laptop 1024px & Tablet 768px
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/03-dashboard-1024.png`, fullPage: true });

    await page.setViewportSize({ width: 768, height: 1024 });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/04-dashboard-768.png`, fullPage: true });

    // Mobile 390px & narrow 320px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/05-dashboard-390.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.setViewportSize({ width: 320, height: 640 });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/05b-dashboard-320.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Back to 1440px for remaining pages & states
    await page.setViewportSize({ width: 1440, height: 900 });

    // Stale data
    await page.evaluate(() => {
      window.localStorage.setItem('elevated_dev_mock_scenario', 'stale_data');
    });
    await page.reload();
    await expect(page.getByText('Cần kiểm tra')).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/06-dashboard-stale-1440.png`, fullPage: true });

    // pH sensor failure
    await page.evaluate(() => {
      window.localStorage.setItem('elevated_dev_mock_scenario', 'ph_read_timeout');
    });
    await page.reload();
    await expect(page.getByText('26.2 °C')).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/07-dashboard-ph-error-1440.png`, fullPage: true });

    // ESP32 offline
    await page.evaluate(() => {
      window.localStorage.setItem('elevated_dev_mock_scenario', 'device_offline');
    });
    await page.reload();
    await expect(page.getByText(/ESP32 ngoại tuyến/i).first()).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/08-dashboard-offline-1440.png`, fullPage: true });

    // Reset to normal
    await page.evaluate(() => {
      window.localStorage.setItem('elevated_dev_mock_scenario', 'normal');
    });
    await page.reload();

    // Monitoring
    await page.getByRole('link', { name: 'Giám sát' }).click();
    await expect(page.getByText('Giám sát cảm biến')).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/09-monitoring-1440.png`, fullPage: true });

    // Feeding + Confirmation Dialog
    await page.getByRole('link', { name: 'Cho cá ăn' }).click();
    await expect(page.getByText('Điều khiển thủ công')).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/10-feeding-1440.png`, fullPage: true });
    await page.getByRole('button', { name: /Cho cá ăn ngay/i }).click();
    await expect(page.getByText('Xác nhận cho cá ăn thủ công')).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/11-feeding-dialog-1440.png`, fullPage: true });
    await page.getByRole('button', { name: 'Hủy' }).click();

    // Schedules
    await page.getByRole('link', { name: 'Lịch cho ăn' }).click();
    await expect(page.getByText('Bật lịch cho ăn tự động')).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/12-schedules-1440.png`, fullPage: true });

    // Alerts
    await page.getByRole('link', { name: 'Cảnh báo' }).click();
    await expect(page.getByText('Cảnh báo & Hoạt động')).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/13-alerts-1440.png`, fullPage: true });

    // Settings
    await page.getByRole('link', { name: 'Cài đặt' }).click();
    await expect(page.getByRole('heading', { name: 'Ngưỡng tham chiếu hiển thị' })).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/14-settings-1440.png`, fullPage: true });
  });
});
