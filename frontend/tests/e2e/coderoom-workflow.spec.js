import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

const credentialsPath = process.env.CODEROOM_E2E_CREDENTIALS
  || new URL('./.qa-credentials.json', import.meta.url);

function loadCredentials() {
  return JSON.parse(readFileSync(credentialsPath, 'utf8'));
}

async function signIn(page, account) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to CodeRoom' })).toBeVisible();
  await page.locator('input[type="email"]').fill(account.email);
  await page.locator('input[autocomplete="current-password"]').fill(account.secret);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('professor and student complete a real CodeRoom programming workflow', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'Full workflow runs on desktop; responsive smoke runs across all viewport projects.');
  test.setTimeout(240_000);

  const credentials = loadCredentials();
  const stamp = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const roomName = `E2E QA Networking Lab ${stamp}`;
  const challengeTitle = `E2E Sum Challenge ${stamp}`;
  const feedback = 'E2E QA review: correct solution, clear logic, and successful edge-case handling.';
  const solution = [
    'n = int(input())',
    'numbers = list(map(int, input().split()))',
    'print(sum(numbers))',
  ].join('\n');

  const professorContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const studentContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const anonymousContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const professor = await professorContext.newPage();
  const student = await studentContext.newPage();
  const anonymous = await anonymousContext.newPage();
  const browserErrors = [];

  for (const page of [professor, student]) {
    page.on('pageerror', (error) => browserErrors.push(error.message));
  }

  try {
    // Professor creates a real room through the UI.
    await signIn(professor, credentials.professor);
    await expect(professor.getByRole('heading', { name: 'Coding Rooms' })).toBeVisible();
    await professor.getByRole('button', { name: /Create room/ }).first().click();
    await professor.getByPlaceholder('e.g. CS 211').fill('CS-E2E');
    await professor.getByPlaceholder('e.g. Data Structures & Algorithms').fill(roomName);
    await professor.getByPlaceholder('e.g. BSCS 2B').fill('BSCS E2E');
    await professor.getByRole('button', { name: 'Create room', exact: true }).last().click();
    await expect(professor.getByText(roomName, { exact: true })).toBeVisible();

    await professor.locator('.room-card').filter({ hasText: roomName }).click();
    await expect(professor.getByRole('heading', { name: roomName })).toBeVisible();
    const joinCode = (await professor.locator('.room-code-card strong').innerText()).trim();
    expect(joinCode).toMatch(/^[A-Z0-9]{6}$/);

    // Professor creates a Python challenge with one visible and one hidden test.
    await professor.getByRole('button', { name: /Classwork/ }).click();
    await professor.getByRole('button', { name: /New challenge/ }).click();
    await professor.getByPlaceholder('e.g. Array Rotation with Two Pointers').fill(challengeTitle);
    await professor.getByPlaceholder('Describe the problem, input format, constraints, and examples...').fill(
      'Read an integer N, then N integers. Print the sum of the integers. Input is valid and contains at least one integer.',
    );
    await professor.locator('.form-grid select').first().selectOption({ label: 'Python' });
    await professor.getByRole('button', { name: 'Tomorrow 11:59 PM' }).click();
    await professor.getByRole('button', { name: /Next Step: Test Cases/ }).click();

    const testCases = professor.locator('.test-edit');
    await expect(testCases).toHaveCount(2);
    await testCases.nth(0).locator('textarea').nth(0).fill('3\n1 2 3');
    await testCases.nth(0).locator('textarea').nth(1).fill('6');
    await testCases.nth(1).locator('textarea').nth(0).fill('4\n4 5 6 7');
    await testCases.nth(1).locator('textarea').nth(1).fill('22');
    await expect(testCases.nth(1).getByText('Sealed Hidden')).toBeVisible();
    await professor.getByRole('button', { name: /Next Step: Grading Rubric/ }).click();
    await expect(professor.getByText(/Total:\s*100\s*\/\s*100 pts/)).toBeVisible();
    await professor.getByRole('button', { name: 'Publish Challenge' }).click();
    await expect(professor.getByText('Challenge posted! Redirecting…')).toBeVisible();
    await expect(professor.getByRole('button', { name: /Classwork/ })).toBeVisible();

    // Anonymous requests cannot create sessions through prototype endpoints or provision tenants.
    await anonymous.goto('/');
    const anonymousRoleSwitchStatus = await anonymous.evaluate(async () => (
      fetch('/api/prototype-role', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'admin' }),
      })
    ).then((response) => response.status));
    expect(anonymousRoleSwitchStatus).toBe(404);

    const anonymousCheckoutStatus = await anonymous.evaluate(async () => (
      fetch('/api/subscriptions/checkout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
    ).then((response) => response.status));
    expect(anonymousCheckoutStatus).toBe(401);

    // Student signs in on a separate browser context and joins with the real room code.
    await signIn(student, credentials.student);
    await expect(student.getByRole('button', { name: /Join Class/ })).toBeVisible();

    const sessionCookiePresent = (await student.context().cookies())
      .some((cookie) => cookie.name === 'coderoom_sid');
    expect(sessionCookiePresent).toBeTruthy();

    const studentSessionStatus = await student.evaluate(async () => (
      fetch('/api/me', { credentials: 'include' }).then((response) => response.status)
    ));
    expect(studentSessionStatus).toBe(200);

    const roomChallengeIds = await professor.evaluate(async ({ targetRoomName, targetChallengeTitle }) => {
      const roomList = await fetch('/api/rooms', { credentials: 'include' }).then((response) => response.json());
      const room = roomList.rooms.find((item) => item.name === targetRoomName);
      if (!room) throw new Error('E2E room was not returned to its owner');
      const detail = await fetch(`/api/rooms/${room.room_id}`, { credentials: 'include' }).then((response) => response.json());
      return { roomId: room.room_id, challengeId: detail.challenges.find((item) => item.title === targetChallengeTitle)?.challenge_id };
    }, { targetRoomName: roomName, targetChallengeTitle: challengeTitle });
    expect(roomChallengeIds.challengeId).toBeTruthy();

    const unjoinedRoomStatus = await student.evaluate(async (roomId) => (
      fetch(`/api/rooms/${roomId}`, { credentials: 'include' }).then((response) => response.status)
    ), roomChallengeIds.roomId);
    expect(unjoinedRoomStatus).toBe(403);

    const unjoinedChallengeStatus = await student.evaluate(async (challengeId) => (
      fetch(`/api/challenges/${challengeId}`, { credentials: 'include' }).then((response) => response.status)
    ), roomChallengeIds.challengeId);
    expect(unjoinedChallengeStatus).toBe(403);

    const unjoinedDryRunStatus = await student.evaluate(async (challengeId) => (
      fetch(`/api/challenges/${challengeId}/run`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'print(1)' }),
      }).then((response) => response.status)
    ), roomChallengeIds.challengeId);
    expect(unjoinedDryRunStatus).toBe(403);

    const studentCheckoutStatus = await student.evaluate(async () => (
      fetch('/api/subscriptions/checkout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
    ).then((response) => response.status));
    expect(studentCheckoutStatus).toBe(403);

    const authenticatedRoleSwitchStatus = await student.evaluate(async () => (
      fetch('/api/prototype-role', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'admin' }),
      })
    ).then((response) => response.status));
    expect(authenticatedRoleSwitchStatus).toBe(404);
    await student.getByRole('button', { name: /Join Class/ }).click();
    await student.getByPlaceholder('e.g. DSVTFY').fill(joinCode);
    await student.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(student.getByRole('heading', { name: roomName })).toBeVisible();

    // Student opens the challenge and confirms hidden test details are masked.
    await student.getByRole('button', { name: /Coding Challenges/ }).click();
    await student.getByRole('button', { name: 'Solve Now', exact: true }).click();
    await expect(student.getByRole('heading', { name: challengeTitle })).toBeVisible();
    await expect(student.getByText('Sealed Grading Test')).toBeVisible();
    await expect(student.getByText('4\n4 5 6 7', { exact: true })).toHaveCount(0);

    // CodeMirror edit and server-side autosave.
    const editor = student.locator('.cm-content');
    await expect(editor).toBeVisible();
    const saveResponsePromise = student.waitForResponse((response) => {
      const url = new URL(response.url());
      return /^\/api\/submissions\/\d+$/.test(url.pathname)
        && response.request().method() === 'PUT';
    });
    await editor.fill(solution);
    const saveResponse = await saveResponsePromise;
    expect(saveResponse.ok()).toBeTruthy();
    await expect(student.locator('.autosave')).toContainText('Saved');

    // Execute sample code in the Docker-backed dry-run console.
    await student.getByPlaceholder(/Type stdin here/).fill('3\n1 2 3');
    const runResponsePromise = student.waitForResponse((response) => {
      const url = new URL(response.url());
      return /^\/api\/challenges\/\d+\/run$/.test(url.pathname)
        && response.request().method() === 'POST';
    });
    await student.getByRole('button', { name: 'Run Code', exact: true }).click();
    const runResponse = await runResponsePromise;
    expect(runResponse.ok()).toBeTruthy();
    await expect(student.locator('.console-exit-badge')).toContainText('Exit 0');
    await expect(student.locator('.console-stdout')).toContainText('6');

    // Final submission executes visible and hidden tests.
    const submitResponsePromise = student.waitForResponse((response) => {
      const url = new URL(response.url());
      return /^\/api\/submissions\/\d+\/submit$/.test(url.pathname)
        && response.request().method() === 'POST';
    });
    await student.getByRole('button', { name: 'Submit Final Solution' }).click();
    await student.getByRole('button', { name: 'Submit solution', exact: true }).click();
    const submitResponse = await submitResponsePromise;
    expect(submitResponse.ok()).toBeTruthy();
    const submitBody = await submitResponse.json();
    expect(submitBody.success).toBe(true);
    expect(submitBody.results.passed_count).toBe(2);
    expect(submitBody.results.total_count).toBe(2);
    await expect(student.getByText('You passed 2 of 2 automated test cases.')).toBeVisible();
    await expect(student.getByText('(Sealed test)')).toBeVisible();

    // Professor opens the submission and saves a manual rubric review.
    await professor.goto('/');
    await expect(professor.getByRole('button', { name: /Review submissions/ })).toBeVisible();
    await professor.getByRole('button', { name: /Review submissions/ }).click();
    await expect(professor.getByRole('heading', { name: 'Submissions' })).toBeVisible();
    await professor.locator('tr').filter({ hasText: challengeTitle }).click();
    await expect(professor.getByRole('heading', { name: /^Review / })).toBeVisible();
    await professor.getByPlaceholder('Constructive feedback on student logic, efficiency, and code style...').fill(feedback);
    await professor.getByRole('button', { name: /Save Review/ }).click();
    await professor.getByRole('button', { name: 'Save grade', exact: true }).click();
    await expect(professor.getByText('Grade and rubric review saved successfully.')).toBeVisible();

    // Student confirms the professor feedback is visible in the result and room grade views.
    await student.goto('/');
    await expect(student.getByRole('button', { name: /Join Class/ })).toBeVisible();
    await student.locator('.room-card').filter({ hasText: roomName }).click();
    await expect(student.getByRole('heading', { name: roomName })).toBeVisible();
    await student.getByRole('button', { name: /My Rubric Grades/ }).click();
    await expect(student.getByText(feedback, { exact: true })).toBeVisible();

    expect(browserErrors).toEqual([]);
  } finally {
    await professorContext.close();
    await studentContext.close();
    await anonymousContext.close();
  }
});
