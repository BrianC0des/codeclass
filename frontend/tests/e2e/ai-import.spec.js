import { test, expect } from '@playwright/test';
import { call, signIn } from './helpers.js';

test('professor can prepare an AI prompt and paste validated challenge JSON', async ({ page }, info) => {
  const roomName = `AI import acceptance ${info.project.name}`;
  await signIn(page, 'prof@wmsu.edu.ph');

  const created = await call(page, 'POST', '/rooms', {
    name: roomName,
    subject_code: 'CS 221',
    section_id: 1,
    term_id: 2,
  });
  expect(created.status).toBe(201);
  const roomId = created.body.room.room_id;

  await page.goto(`/#/class/${roomId}`);
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Import challenges' }).click();
  await expect(page.locator('.ai-import')).toBeVisible();

  await page.getByLabel('Topic or lesson').fill('Linked lists');
  await page.getByLabel('Programming language').selectOption('C++');
  await page.getByLabel('Difficulty').selectOption('Medium');
  await page.getByLabel('Number of challenges').fill('1');
  await page.getByLabel('Additional instructions (optional)').fill('Include insertion and deletion edge cases.');
  await page.getByRole('button', { name: 'Preview prompt' }).click();
  await page.getByText('View prompt text').click();
  await expect(page.locator('.ai-prompt-preview pre')).toContainText('Return valid JSON only');
  await expect(page.locator('.ai-prompt-preview pre')).toContainText('Linked lists');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy AI prompt' }).click();
  await expect(page.getByRole('status')).toContainText('Prompt copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Linked lists');

  const jsonField = page.getByLabel('Challenge JSON');
  await jsonField.fill('{"challenges":[]}');
  await page.getByRole('button', { name: 'Validate JSON' }).click();
  await expect(page.getByRole('alert')).toContainText('non-empty "challenges" array');

  const challenge = {
    title: 'Linked list insertion',
    description: 'Insert a value at the end of a singly linked list and print the resulting values.',
    language: 'C++',
    difficulty: 'Medium',
    starter_code: '',
    deadline: '',
    rubrics: [
      { id: 'correctness', criterion: 'Correctness', description: 'Produces correct output.', max_points: 60, is_auto: true, levels: [] },
      { id: 'quality', criterion: 'Code quality', description: 'Uses clear and organized code.', max_points: 40, is_auto: false, levels: [{ label: 'Excellent', points: 40 }, { label: 'Satisfactory', points: 25 }, { label: 'Needs improvement', points: 10 }] },
    ],
    test_cases: [
      { input: '3 1 2 3 4', expected_output: '1 2 3 4', is_hidden: false },
      { input: '0 9', expected_output: '9', is_hidden: true },
    ],
  };
  const validJson = JSON.stringify({ challenges: [challenge] });
  await page.locator('.ai-file-button input[type="file"]').setInputFiles({
    name: 'ai-challenge.json',
    mimeType: 'application/json',
    buffer: Buffer.from(validJson),
  });
  await expect(page.getByText('ai-challenge.json')).toBeVisible();
  await expect(page.getByText('1 challenge ready to import')).toBeVisible();

  await jsonField.fill(validJson);
  await page.getByRole('button', { name: 'Validate JSON' }).click();
  await expect(page.getByText('1 challenge ready to import')).toBeVisible();
  await expect(page.getByRole('row', { name: /Linked list insertion C\+\+ Medium 2 100 pts/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath('ai-import-modal.png'), fullPage: true });

  await page.getByRole('button', { name: 'Import 1 challenge' }).click();
  await expect(page.getByText('Imported 1 challenge.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: roomName })).toBeVisible();
});
