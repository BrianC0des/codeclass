import { test, expect } from '@playwright/test';
import { RUBRIC, call, deadline, shot, signIn } from './helpers.js';

// Every screen at every size: no script errors, no sideways scrolling, and a picture to look at.
async function check(page, info, name) {
  await expect(page.locator('.loading-screen')).toHaveCount(0);
  await shot(page, info, name);
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
}

test('every screen fits', async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await check(page, info, 'landing');
  await page.getByRole('button', { name: 'Sign In' }).first().click();
  await check(page, info, 'signin');
  await page.getByRole('button', { name: 'Close modal' }).click();

  await signIn(page, 'prof@wmsu.edu.ph');
  const { body: made } = await call(page, 'POST', '/rooms', { name: `Object-Oriented Programming ${info.project.name}`, subject_code: 'CS 122', section_id: 1, term_id: 2 });
  const room = made.room;
  for (const title of ['Temperature table', 'Bank account with overdraft protection', 'Word count']) {
    const res = await call(page, 'POST', '/challenges', {
      room_id: room.room_id, title, description: 'Read numbers and print a table.', language: 'Java', deadline: deadline(title.length), rubrics: RUBRIC,
      test_cases: [{ input: '1 2 3', expected_output: '6' }, { input: '4', expected_output: '4', is_hidden: 1 }],
    });
    expect(res.status).toBe(201);
  }
  const { body: detail } = await call(page, 'GET', `/rooms/${room.room_id}`);
  const challengeId = detail.challenges[0].challenge_id;

  await page.reload();
  await check(page, info, 'prof-classes');
  for (const tab of ['challenges', 'announcements', 'people', 'monitor']) {
    await page.goto(`/#/class/${room.room_id}/${tab}`);
    await check(page, info, `prof-class-${tab}`);
  }
  await page.goto(`/#/edit-challenge/${challengeId}`);
  for (const tab of ['Problem', 'Test cases', 'Grading']) {
    await page.locator('.builder-nav').getByRole('button', { name: tab }).click();
    await check(page, info, `prof-edit-${tab.replace(' ', '')}`);
  }
  await page.goto('/#/settings');
  await check(page, info, 'settings');

  const student = await (await browser.newContext({ ...info.project.use })).newPage();
  student.on('pageerror', (e) => errors.push(e.message));
  await signIn(student, 'student2@wmsu.edu.ph');
  await call(student, 'POST', '/rooms/join', { join_code: room.join_code });
  const { body: pending } = await call(page, 'GET', `/rooms/${room.room_id}/enrollments?status=pending`);
  await call(page, 'POST', `/rooms/${room.room_id}/enrollments/${pending.enrollments[0].enrollment_id}`, { action: 'approve' });
  await student.reload();
  await check(student, info, 'student-classes');
  await student.goto('/#/todo');
  await check(student, info, 'student-todo');
  await student.goto(`/#/class/${room.room_id}`);
  await check(student, info, 'student-class');
  await student.goto(`/#/challenge/${challengeId}`);
  await expect(student.getByText('start from a basic outline')).toBeVisible();
  await check(student, info, 'student-workspace');

  const admin = await (await browser.newContext({ ...info.project.use })).newPage();
  admin.on('pageerror', (e) => errors.push(e.message));
  await signIn(admin, 'admin@wmsu.edu.ph');
  for (const path of ['home', 'users', 'academics', 'new-professor']) {
    await admin.goto(`/#/${path}`);
    await check(admin, info, `admin-${path}`);
  }
  expect(errors).toEqual([]);
});
