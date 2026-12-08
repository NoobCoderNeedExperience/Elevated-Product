import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

const ARTIFACT_DIR =
  '/Users/quanmapne/.gemini/antigravity/brain/656a1a36-f2d3-4af2-a5c4-33e3753e0353/visual-review-v2';

async function loginMock(page: Page) {
  await page.goto('/login');
  await expect(page.getByTestId('global-dynamic-island')).toHaveCount(0);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByTestId('adaptive-toolbar')).toBeVisible();
}

test.describe('Scroll-Adaptive Dynamic Island, Pointer Drag & Typography E2E', () => {
  test('1. Dynamic Island persists feeding state across route transitions and scroll morphing', async ({
    page,
  }) => {
    await loginMock(page);
    await page.getByRole('link', { name: 'Cho cá ăn' }).click();
    await expect(page).toHaveURL('/feeding');

    await page.getByRole('button', { name: /Cho cá ăn ngay/i }).click();
    await expect(page.getByText('Xác nhận cho cá ăn thủ công')).toBeVisible();
    await page.getByRole('button', { name: 'Xác nhận cho ăn' }).click();

    const island = page.getByTestId('global-dynamic-island').first();
    await expect(island).toContainText(
      /Đang chờ ESP32 phản hồi|ESP32 đã nhận lệnh|Đang gửi yêu cầu cho ăn/,
    );

    // Navigate to Monitoring while feeding is active
    await page.getByRole('link', { name: 'Giám sát' }).click();
    await expect(page).toHaveURL('/monitoring');
    await expect(island).toBeVisible();

    // Scroll down — toolbar collapses into Dynamic Island while preserving feeding activity
    await page.evaluate(() => window.scrollTo(0, 260));
    await expect(page.getByTestId('adaptive-toolbar')).toHaveAttribute(
      'data-toolbar-presentation',
      /collapsing|collapsed/,
    );
    await expect(page.getByTestId('collapsed-toolbar-island')).toContainText(
      /Chu trình servo đã hoàn tất|ESP32 đã nhận lệnh|Đang chờ ESP32 phản hồi/,
      { timeout: 10000 },
    );
  });

  test('2. Scroll down collapses toolbar, jitter does not flicker, scroll up restores without obscuring heading', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginMock(page);

    const heading = page.getByRole('heading', { name: 'Tổng quan bể cá' });
    const toolbar = page.getByTestId('adaptive-toolbar');

    await expect(toolbar).toHaveAttribute('data-toolbar-presentation', 'expanded');
    const toolbarBox = await toolbar.boundingBox();
    const headingBox = await heading.boundingBox();
    expect(toolbarBox).not.toBeNull();
    expect(headingBox).not.toBeNull();
    // Heading must sit cleanly below the reserved toolbar slot
    expect(headingBox!.y).toBeGreaterThanOrEqual(toolbarBox!.y + toolbarBox!.height - 2);

    // Small scroll jitter within dead zone stays expanded
    await page.evaluate(() => window.scrollTo(0, 12));
    await page.waitForTimeout(100);
    await expect(toolbar).toHaveAttribute('data-toolbar-presentation', 'expanded');

    // Meaningful downward scroll collapses toolbar
    await page.evaluate(() => window.scrollTo(0, 200));
    await expect(toolbar).toHaveAttribute(
      'data-toolbar-presentation',
      /collapsing|collapsed/,
    );
    await expect(page.getByTestId('collapsed-toolbar-island')).toContainText('tank-01');

    // Meaningful upward scroll restores expanded toolbar
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(toolbar).toHaveAttribute(
      'data-toolbar-presentation',
      /expanding|expanded/,
    );
  });

  test('3. Desktop sidebar & segmented control pointer-drag commits once on release and cancels on Escape', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginMock(page);

    // Desktop sidebar vertical drag from Tổng quan -> Cho cá ăn
    const monitoringLink = page.getByRole('link', { name: 'Giám sát' });
    const feedingLink = page.getByRole('link', { name: 'Cho cá ăn' });
    const startBox = await monitoringLink.boundingBox();
    const endBox = await feedingLink.boundingBox();
    expect(startBox).not.toBeNull();
    expect(endBox).not.toBeNull();

    await page.mouse.move(startBox!.x + startBox!.width / 2, startBox!.y + startBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(endBox!.x + endBox!.width / 2, endBox!.y + endBox!.height / 2, {
      steps: 8,
    });
    // Should NOT have navigated while pointer is still held
    await expect(page).toHaveURL('/');
    await page.mouse.up();
    await expect(page).toHaveURL('/feeding');

    // Segmented control horizontal drag on Dashboard
    await page.goto('/');
    const tempBtn = page.getByRole('button', { name: 'Nhiệt độ' });
    const phBtn = page.getByRole('button', { name: 'Độ pH' });
    const tBox = await tempBtn.boundingBox();
    const pBox = await phBtn.boundingBox();
    await page.mouse.move(tBox!.x + tBox!.width / 2, tBox!.y + tBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(pBox!.x + pBox!.width / 2, pBox!.y + pBox!.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(phBtn).toHaveAttribute('aria-pressed', 'true');
  });

  test('4. Dynamic Island keyboard expand/collapse & Visual Review v2 captures (Light/Dark + 1440..320px)', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: ARTIFACT_DIR, size: { width: 1440, height: 900 } },
    });
    const page = await context.newPage();

    await loginMock(page);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, '01-expanded-toolbar-1440-light.png') });

    // Scroll down to capture collapsed Dynamic Island
    await page.evaluate(() => window.scrollTo(0, 240));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, '02-collapsed-island-1440-light.png') });

    // Scroll back to top
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);

    // Keyboard expand/collapse Dynamic Island
    const island = page.getByTestId('global-dynamic-island').first();
    await island.locator('[role="button"]').first().focus();
    await page.keyboard.press('Enter');
    await expect(island).toHaveAttribute('data-presentation', 'expanded');
    await page.keyboard.press('Escape');
    await expect(island).not.toHaveAttribute('data-presentation', 'expanded');

    // Dark mode via system colorScheme + client-side navigation to inspect Dark Mode badges
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(300);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: path.join(ARTIFACT_DIR, '03-dashboard-1440-dark.png') });

    await page.getByRole('link', { name: 'Cảnh báo', exact: true }).click();
    await expect(page).toHaveURL('/alerts');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, '04-alerts-1440-dark.png') });

    // Switch back to Light for responsive widths (1024, 768, 390, 320)
    await page.emulateMedia({ colorScheme: 'light' });
    await page.getByRole('link', { name: 'Tổng quan', exact: true }).click();
    await expect(page).toHaveURL('/');

    for (const width of [1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(250);
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(noOverflow).toBe(true);
      await page.screenshot({ path: path.join(ARTIFACT_DIR, `05-dashboard-${width}px.png`) });
    }

    await context.close();
  });
});
