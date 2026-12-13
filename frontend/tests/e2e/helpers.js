import { expect } from '@playwright/test';

export const PASSWORD = 'Testing-only-1'; // same as TEST_PASSWORD in scripts/setup_test_db.php
export const shot = async (page, info, name) => {
  await expect(page.locator('.loading-screen')).toHaveCount(0);
  await page.screenshot({ path: `test-results/shots/${info.project.name}-${name}.png` });
};

export async function signIn(page, email) {
  await page.goto('/#signin');
  await page.getByLabel('School email or Student ID').fill(email);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await expect(page.getByRole('heading', { level: 1, name: /Classes|Overview|Administrator overview/ })).toBeVisible();
}

// Calls the API with the page's own session.
export const call = (page, method, path, body) => page.evaluate(async ([m, p, b]) => {
  const res = await fetch(`/api${p}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return { status: res.status, body: await res.json() };
}, [method, path, body]);

export const deadline = (days = 2) => {
  const d = new Date(Date.now() + days * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} 17:00:00`;
};

export const RUBRIC = [
  { criterion: 'Correct output', max_points: 60, is_auto: true },
  { criterion: 'Readable code', description: 'Clear names.', max_points: 40, is_auto: false, levels: [{ label: 'Clear', points: 40 }, { label: 'Needs work', points: 20 }, { label: 'Poor', points: 0 }] },
];
