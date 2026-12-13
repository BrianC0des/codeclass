import { test, expect } from '@playwright/test';
import { call, signIn } from './helpers.js';

test('professor can customize a classroom banner and keep it after reload', async ({ page }, info) => {
  await signIn(page, 'prof@wmsu.edu.ph');
  const roomName = `Card appearance check ${info.project.name}`;
  const created = await call(page, 'POST', '/rooms', {
    name: roomName, subject_code: 'CS 290', section_id: 1, term_id: 2,
  });
  expect(created.status).toBe(201);

  await page.reload();
  const card = page.locator('.class-card').filter({ hasText: roomName });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Customize card' }).click();
  await expect(page.getByRole('dialog', { name: 'Customize classroom card' })).toBeVisible();
  await page.getByRole('button', { name: 'Emerald' }).click();
  await expect(card.locator('.class-card-header')).toHaveCSS('background-color', 'rgb(23, 107, 82)');

  await page.reload();
  const restoredCard = page.locator('.class-card').filter({ hasText: roomName });
  await expect(restoredCard.locator('.class-card-header')).toHaveCSS('background-color', 'rgb(23, 107, 82)');
  await restoredCard.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Customize card' }).click();
  await page.getByRole('button', { name: 'Use default' }).click();
  await expect(restoredCard.locator('.class-card-header')).not.toHaveCSS('background-color', 'rgb(23, 107, 82)');
});
