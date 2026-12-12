import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

const credentialsPath = new URL('./.qa-credentials.json', import.meta.url);

test('additional teammate student account can sign in', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'Account login smoke test runs on desktop only.');
  const teammate = JSON.parse(readFileSync(credentialsPath, 'utf8')).student_teammate;
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.locator('input[type="email"]').fill(teammate.email);
  await page.locator('input[autocomplete="current-password"]').fill(teammate.secret);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('professor completes room and challenge CRUD plus academic-term read/write', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'CRUD workflow runs on desktop only.');
  test.setTimeout(90000);

  const professor = JSON.parse(readFileSync(credentialsPath, 'utf8')).professor;
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.locator('input[type="email"]').fill(professor.email);
  await page.locator('input[autocomplete="current-password"]').fill(professor.secret);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Coding Rooms' })).toBeVisible();

  const api = async (path, method = 'GET', body) => page.evaluate(async ({ path, method, body }) => {
    const response = await fetch(path, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data = null;
    try { data = await response.json(); } catch {}
    return { status: response.status, data };
  }, { path, method, body });

  const stamp = `${Date.now()}-${randomUUID().slice(0, 6)}`;
  let roomId;
  try {
    const created = await api('/api/rooms', 'POST', {
      name: `CRUD Room ${stamp}`, subject_code: 'CRUD-TEST', program: 'BSCS',
      section: 'QA CRUD', year_level: '1st Year',
    });
    expect(created.status).toBe(201);
    roomId = created.data.room.room_id;

    const read = await api(`/api/rooms/${roomId}`);
    expect(read.status).toBe(200);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Coding Rooms' })).toBeVisible();
    await page.locator('.room-card').filter({ hasText: `CRUD Room ${stamp}` }).click();
    await expect(page.getByRole('heading', { name: `CRUD Room ${stamp}` })).toBeVisible();
    await page.getByRole('button', { name: 'Actions' }).first().click();
    await page.getByRole('button', { name: 'Edit Class' }).click();
    const roomModal = page.locator('.modal-backdrop');
    await roomModal.locator('input').nth(0).fill(`CRUD Room Updated ${stamp}`);
    await roomModal.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { name: `CRUD Room Updated ${stamp}` })).toBeVisible();
    const reread = await api(`/api/rooms/${roomId}`);
    expect(JSON.stringify(reread.data)).toContain(`CRUD Room Updated ${stamp}`);

    const deadline = new Date(Date.now() + 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const challenge = await api('/api/challenges', 'POST', {
      room_id: roomId, title: `CRUD Challenge ${stamp}`, description: 'CRUD verification challenge',
      language: 'Python', difficulty: 'Easy', deadline,
      test_cases: [{ input: '2\\n1 2', expected_output: '3', is_hidden: false }],
    });
    expect(challenge.status).toBe(201);
    const challengeId = challenge.data.challenge.challenge_id;

    expect((await api(`/api/challenges/${challengeId}`)).status).toBe(200);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Coding Rooms' })).toBeVisible();
    await page.locator('.room-card').filter({ hasText: `CRUD Room Updated ${stamp}` }).click();
    await page.getByRole('button', { name: /Classwork/ }).click();
    const originalChallengeRow = page.locator('tr').filter({ hasText: `CRUD Challenge ${stamp}` });
    await expect(originalChallengeRow).toBeVisible();
    await originalChallengeRow.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('button', { name: 'Edit challenge' }).click();
    const challengeModal = page.locator('.modal-backdrop');
    await challengeModal.locator('input').nth(0).fill(`CRUD Challenge Updated ${stamp}`);
    await challengeModal.locator('select').nth(1).selectOption('Medium');
    await challengeModal.getByRole('button', { name: 'Save changes' }).click();
    const updatedChallenge = await api(`/api/challenges/${challengeId}`);
    expect(JSON.stringify(updatedChallenge.data)).toContain(`CRUD Challenge Updated ${stamp}`);

    const rubric = [
      { id: 'correctness', criterion: 'Correctness', description: 'Passes all required tests', max_points: 70, is_auto: true },
      { id: 'readability', criterion: 'Readability', description: 'Clear structure and naming', max_points: 30, is_auto: false },
    ];
    expect((await api(`/api/challenges/${challengeId}`, 'PUT', { rubrics: rubric })).status).toBe(200);
    const updatedRubric = await api(`/api/challenges/${challengeId}`);
    expect(JSON.stringify(updatedRubric.data)).toContain('Readability');

    const challengeRow = page.locator('tr').filter({ hasText: `CRUD Challenge Updated ${stamp}` });
    await expect(challengeRow).toBeVisible();
    await challengeRow.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('button', { name: 'Delete challenge' }).click();
    await page.getByRole('button', { name: 'Delete challenge', exact: true }).last().click();
    await expect(challengeRow).toHaveCount(0);
    expect((await api(`/api/challenges/${challengeId}`)).status).toBe(404);

    const term = await api('/api/academic-term');
    expect(term.status).toBe(200);
    expect(Array.isArray(term.data.available_sections)).toBeTruthy();
    expect((await api('/api/academic-term', 'POST', {
      term_mode: term.data.mode,
      school_year: term.data.active_school_year,
      semester: term.data.active_semester,
    })).status).toBe(200);

    await page.getByRole('button', { name: 'Actions' }).first().click();
    await page.getByRole('button', { name: 'Delete Class' }).click();
    const deleteRoomModal = page.locator('.modal-backdrop');
    await deleteRoomModal.locator('textarea').fill('Automated CRUD UI cleanup');
    await deleteRoomModal.getByRole('button', { name: 'Delete class', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Coding Rooms' })).toBeVisible();
    expect((await api(`/api/rooms/${roomId}`)).status).toBe(404);
  } finally {
    if (roomId) {
      const deleted = await api(`/api/rooms/${roomId}`, 'DELETE', {
        reason: 'Automated QA cleanup',
      });
      expect([200, 404]).toContain(deleted.status);
    }
  }
});

test('administrator completes user CRUD through the authenticated UI session', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'Admin CRUD workflow runs on desktop only.');
  test.setTimeout(60000);

  const admin = JSON.parse(readFileSync(credentialsPath, 'utf8')).admin;
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.locator('input[type="email"]').fill(admin.email);
  await page.locator('input[autocomplete="current-password"]').fill(admin.secret);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('.sidebar').getByRole('button', { name: 'Manage Users' }).click();
  await expect(page.getByRole('heading', { name: 'Manage users' })).toBeVisible();

  const api = async (path, method = 'GET', body) => page.evaluate(async ({ path, method, body }) => {
    const response = await fetch(path, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data = null;
    try { data = await response.json(); } catch {}
    return { status: response.status, data };
  }, { path, method, body });

  const stamp = `${Date.now()}-${randomUUID().slice(0, 6)}`;
  const userEmail = `qa.crud.${stamp}@wmsu.edu.ph`;
  let userId;
  try {
    const created = await api('/api/admin/users', 'POST', {
      first_name: 'CRUD', last_name: 'QA', email: userEmail,
      password: `Temp-${randomUUID()}-A9!`, role: 'student',
      student_number: `QA${Date.now()}`, program: 'BSCS',
      year_level: '1st Year', section: 'QA CRUD', institution_id: 1,
    });
    expect(created.status).toBe(201);
    userId = created.data.user.user_id;

    const list = await api('/api/admin/users');
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.data)).toContain(userEmail);

    await page.reload();
    await page.locator('.sidebar').getByRole('button', { name: 'Manage Users' }).click();
    const userRow = page.locator('tr').filter({ hasText: userEmail });
    await expect(userRow).toBeVisible();
    await userRow.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('button', { name: 'Edit user' }).click();
    const editModal = page.locator('.modal-backdrop');
    await editModal.locator('input').nth(0).fill('CRUD Updated');
    await editModal.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('CRUD Updated QA', { exact: true })).toBeVisible();
    const afterUpdate = await api('/api/admin/users');
    expect(JSON.stringify(afterUpdate.data)).toContain('CRUD Updated');

    const updatedRow = page.locator('tr').filter({ hasText: userEmail });
    await updatedRow.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('button', { name: 'Remove user' }).click();
    await page.getByRole('button', { name: 'Remove user', exact: true }).last().click();
    await expect(page.locator('tr').filter({ hasText: userEmail })).toHaveCount(0);
  } finally {
    if (userId) await api(`/api/admin/users/${userId}`, 'DELETE');
  }
});
