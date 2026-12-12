import { test, expect } from '@playwright/test';

test('landing page renders without uncaught browser errors', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page).toHaveTitle(/CodeRoom/i);
  await expect(page.locator('#root')).toBeVisible();
  await expect(
    page.getByRole('heading', {
      name: /Hybrid Offline-First CS Laboratory & Practical Exam Suite/i,
    }),
  ).toBeVisible();

  expect(pageErrors).toEqual([]);
});
