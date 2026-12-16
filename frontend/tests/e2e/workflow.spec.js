import { test, expect } from '@playwright/test';
import { call, signIn, shot } from './helpers.js';

test('a professor posts a challenge, a student solves it, the professor grades it', async ({ browser }, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'The full workflow runs once, on desktop.');
  test.setTimeout(240_000);
  const prof = await (await browser.newContext()).newPage();
  const student = await (await browser.newContext()).newPage();
  const errors = [];
  for (const page of [prof, student]) page.on('pageerror', (e) => errors.push(e.message));

  // Class
  await signIn(prof, 'prof@wmsu.edu.ph');
  await prof.getByRole('button', { name: 'Create a class' }).click();
  await prof.getByLabel('Class name').fill('Data Structures');
  await prof.getByLabel('Subject code').fill('CS 121');
  await prof.getByLabel('Section').selectOption('1');
  await prof.getByLabel('Academic term').selectOption('2');
  await prof.getByRole('button', { name: 'Create class', exact: true }).click();
  await expect(prof.getByRole('heading', { level: 1, name: 'Data Structures' })).toBeVisible();
  const code = (await prof.locator('.join-code').innerText()).trim();
  const { body: roomList } = await call(prof, 'GET', '/rooms');
  const roomId = roomList.rooms.find((item) => item.join_code === code).room_id;

  // Challenge
  await prof.getByRole('button', { name: 'New challenge' }).click();
  await prof.getByLabel('Title').fill('Average grade');
  await prof.getByLabel('What the program should do').fill('Read a name, then a line of grades.\nPrint the name and the average with one decimal.');
  await prof.getByRole('button', { name: 'In a week' }).click();
  await shot(prof, info, 'builder-problem');
  await prof.getByRole('button', { name: /^Test cases/ }).click();
  await prof.getByLabel('Input').fill('Amina\n88 92 79');
  await prof.getByRole('button', { name: 'Add a case' }).click();
  await prof.getByLabel('Input').nth(1).fill('Ben\n100');
  await prof.getByRole('textbox', { name: 'Your solution' }).click();
  const solution = ['name = input()', 'g = [int(x) for x in input().split()]', 'print(f"{name}: {sum(g) / len(g):.1f}")'];
  await prof.keyboard.insertText(solution.join('\n'));
  await prof.getByRole('button', { name: 'Fill empty outputs' }).click();
  await expect(prof.getByLabel('Expected output').first()).toHaveValue('Amina: 86.3', { timeout: 30000 });
  await expect(prof.getByLabel('Expected output').nth(1)).toHaveValue('Ben: 100.0');
  await shot(prof, info, 'builder-tests');
  await prof.getByRole('button', { name: /^Grading/ }).click();
  await prof.getByLabel('Criterion 2 points').fill('20');
  await expect(prof.getByText('95 of 100 points. Add 5 more.')).toBeVisible();
  await prof.getByRole('button', { name: 'Post challenge' }).click();
  await expect(prof.getByRole('alert')).toContainText('must add up to 100');
  await prof.getByLabel('Criterion 2 points').fill('25');
  await shot(prof, info, 'builder-grading');
  await prof.getByRole('button', { name: 'Post challenge' }).click();
  await expect(prof.getByRole('button', { name: 'Average grade' })).toBeVisible();

  // Announcement
  await prof.getByRole('button', { name: /^Announcements/ }).click();
  await prof.getByLabel('New announcement').fill('Bring your ID on Friday.');
  await prof.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(prof.locator('.post')).toContainText('Bring your ID');

  // The student joins: same email domain as the professor
  await signIn(student, 'student1@wmsu.edu.ph');
  await student.getByRole('button', { name: 'Join a class' }).click();
  await student.getByLabel('Class code').fill(code.toLowerCase());
  await student.getByRole('button', { name: 'Join class', exact: true }).click();
  await expect(student.getByRole('heading', { level: 1, name: 'Data Structures' })).toBeVisible();
  await expect(student.getByText('Request pending')).toBeVisible();
  const { body: requests } = await call(prof, 'GET', `/rooms/${roomId}/enrollments?status=pending`);
  await call(prof, 'POST', `/rooms/${roomId}/enrollments/${requests.enrollments[0].enrollment_id}`, { action: 'approve' });
  await student.reload();
  await student.goto(`/#/class/${roomId}`);
  await student.getByRole('button', { name: /^Announcements/ }).click();
  await expect(student.getByText('Bring your ID on Friday.')).toBeVisible();
  await student.getByRole('button', { name: /^Challenges/ }).click();
  await student.getByRole('button', { name: 'Start', exact: true }).click();

  // Writes the whole program by hand and talks to it
  const editor = student.getByRole('textbox', { name: 'Python code' });
  await editor.click();
  await student.keyboard.type('name = input("Name: ")\nprint("Hi", name)\n');
  await student.keyboard.press('Control+Enter');
  await student.getByLabel('Program input').waitFor({ timeout: 30000 });
  await expect(student.getByRole('log')).toContainText('Name: ');
  await student.keyboard.type('Sari');
  await student.keyboard.press('Enter');
  await expect(student.getByRole('log')).toContainText('Hi Sari', { timeout: 15000 });
  await expect(student.getByRole('log')).toContainText('exit code 0');
  await shot(student, info, 'workspace-terminal');

  // Syntax error, then a wrong answer, then an own case
  const replace = async (text) => { await editor.click(); await student.keyboard.press('Control+a'); await student.keyboard.insertText(text); };
  await replace('print(');
  await student.getByRole('button', { name: 'Run tests' }).click();
  await expect(student.getByText('Python could not read this program')).toBeVisible({ timeout: 30000 });
  await shot(student, info, 'workspace-error');
  await replace('name = input()\nprint(name)\n');
  await student.getByRole('button', { name: 'Run tests' }).click();
  await expect(student.locator('.case-list')).toContainText('Wrong answer', { timeout: 30000 });
  await shot(student, info, 'workspace-wrong');
  await replace(solution.join('\n'));
  await student.getByRole('button', { name: 'Add your own case' }).click();
  await student.getByLabel('Case input').fill('Cy\n50 60');
  await student.getByLabel('Case expected output').fill('Cy: 55.0');
  await student.getByRole('button', { name: 'Run tests' }).click();
  await expect(student.getByText('2 of 2 passed')).toBeVisible({ timeout: 30000 });
  await shot(student, info, 'workspace-passed');

  // Paste is blocked, and a refresh keeps the work
  await editor.click();
  await student.evaluate(() => document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })));
  await expect(student.getByText('Paste is disabled in this assessment.')).toBeVisible();
  await expect(student.getByText('Saved', { exact: true })).toBeVisible();
  await student.reload();
  await expect(editor).toContainText('len(g)');

  await expect(student.locator('html')).toHaveAttribute('data-theme', 'dark');
  await student.getByRole('tab', { name: 'Grading' }).click();
  await shot(student, info, 'workspace-dark');

  await student.getByRole('button', { name: 'Submit', exact: true }).click();
  await student.getByRole('dialog').getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(student.getByText('/ 60 points so far')).toBeVisible({ timeout: 30000 });
  await expect(student.getByText('2 of 2 passed')).toBeVisible();
  await expect(student.locator('body')).not.toContainText('Ben');
  await shot(student, info, 'result-waiting');

  // Review
  await prof.getByRole('button', { name: 'Submissions', exact: true }).click();
  await shot(prof, info, 'submissions');
  await prof.getByRole('button', { name: 'Review submission', exact: true }).first().click();
  await expect(prof.getByRole('button', { name: 'Save grade' })).toBeDisabled();
  await prof.getByRole('button', { name: 'Show program output' }).click();
  await prof.getByRole('button', { name: /Works but roundabout/ }).click();
  await prof.getByRole('button', { name: /^Clear/ }).click();
  await prof.getByLabel('Feedback').fill('Good. Check for an empty list of grades.');
  await expect(prof.locator('.score-total strong')).toHaveText('90');
  await shot(prof, info, 'review');
  await prof.getByRole('button', { name: 'Save grade' }).click();
  await expect(prof.getByText('Grade saved.')).toBeVisible();

  await student.reload();
  await expect(student.locator('.score-total strong')).toHaveText('90');
  await expect(student.getByText('Check for an empty list of grades.')).toBeVisible();
  await shot(student, info, 'result-graded');

  // Back works, and an opened challenge can be edited without touching results
  await prof.getByRole('button', { name: /^Data Structures/ }).first().click();
  await shot(prof, info, 'class');
  await prof.getByRole('button', { name: 'Average grade' }).click();
  await expect(prof.getByText('1 student has already submitted.')).toBeVisible();
  await prof.goBack();
  await expect(prof.getByRole('heading', { level: 1, name: 'Data Structures' })).toBeVisible();
  await prof.getByRole('button', { name: 'Live monitor' }).click();
  await expect(prof.getByRole('cell', { name: 'Submitted' })).toBeVisible();
  await shot(prof, info, 'monitor');
  expect(errors).toEqual([]);
});

test('a student cannot access class content before approval', async ({ browser }, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'Runs once.');
  const prof = await (await browser.newContext()).newPage();
  await signIn(prof, 'prof@wmsu.edu.ph');
  const { body: made } = await call(prof, 'POST', '/rooms', { name: 'Approval gate', subject_code: 'CS 199', section_id: 1, term_id: 2 });
  const roomId = made.room.room_id;
  const student = await (await browser.newContext()).newPage();
  await signIn(student, 'student3@wmsu.edu.ph');
  await student.getByRole('button', { name: 'Join a class' }).click();
  await student.getByLabel('Class code').fill(made.room.join_code);
  await student.getByRole('button', { name: 'Join class', exact: true }).click();
  await expect(student.getByText('Request pending')).toBeVisible();
  const { body: detail } = await call(student, 'GET', `/rooms/${roomId}`);
  expect(detail.enrollment_status).toBe('pending');
  expect(detail.challenges).toEqual([]);
  expect(detail.posts).toEqual([]);
});
