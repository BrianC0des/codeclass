import { test, expect } from '@playwright/test';
import { call, signIn } from './helpers.js';

const unique = (label) => `${label}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@wmsu.edu.ph`;

// Admin account/academic-structure workflows (CodeRoom-reviewed items 1, 2, 3, 4, 5, 6, 7).
test.describe('admin account and academic-structure workflows', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'Admin workflows run once, on desktop.');
  });

  test('admin creates a professor account', async ({ page }) => {
    const email = unique('newprof');
    await signIn(page, 'admin@wmsu.edu.ph');
    await page.goto('/#/new-professor');
    await page.getByLabel('First name').fill('Nina');
    await page.getByLabel('Last name').fill('Villanueva');
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Temporary passwords — save these now' })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    const tempPassword = (await page.locator('code').first().innerText()).trim();
    expect(tempPassword.length).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'I saved these' }).click();
  });

  test('admin cannot create student accounts', async ({ page }) => {
    await signIn(page, 'admin@wmsu.edu.ph');
    await page.goto('/#/users');
    await page.getByRole('button', { name: 'Add account' }).click();
    const roles = await page.getByRole('dialog').getByLabel('Role').locator('option').allTextContents();
    expect(roles).not.toContain('Student');
    await page.getByRole('button', { name: 'Cancel' }).click();
    const result = await call(page, 'POST', '/admin/users', {
      first_name: 'Leo', last_name: 'Tan', email: unique('blocked-student'), role: 'student',
    });
    expect(result.status).toBe(403);
  });

  test('admin imports accounts from a CSV file', async ({ page }) => {
    const email = unique('import-csv');
    await signIn(page, 'admin@wmsu.edu.ph');
    await page.goto('/#/users');
    const csv = `first_name,last_name,email,role\nCarla,Reyes,${email},professor`;
    await page.getByRole('button', { name: 'Actions' }).first().click();
    await page.getByRole('button', { name: 'Import accounts (CSV)' }).click();
    await page.setInputFiles('input[type="file"]', { name: 'accounts.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') });
    await page.getByRole('button', { name: 'Import accounts' }).click();
    await expect(page.getByText(/Import complete: 1 created, 0 already existed, 0 skipped\./)).toBeVisible();
    await expect(page.getByRole('cell', { name: email, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'I saved these' }).click();
  });

  test('a CSV import skips a malformed row and never overwrites an existing account', async ({ page }) => {
    const existing = unique('reimport');
    // Seed one account first, via the API, so the import below can prove it is left untouched.
    const admin = page;
    await signIn(admin, 'admin@wmsu.edu.ph');
    await call(admin, 'POST', '/admin/users', { first_name: 'Original', last_name: 'Person', email: existing, role: 'professor' });
    await page.goto('/#/users');
    const newEmail = unique('import-csv-mixed');
    const csv = `first_name,last_name,email,role\nAlready,There,${existing},professor\nBad,Row,,professor\nFresh,Face,${newEmail},professor`;
    await page.getByRole('button', { name: 'Actions' }).first().click();
    await page.getByRole('button', { name: 'Import accounts (CSV)' }).click();
    await page.setInputFiles('input[type="file"]', { name: 'mixed.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') });
    await page.getByRole('button', { name: 'Import accounts' }).click();
    await expect(page.getByText(/Import complete: 1 created, 1 already existed, 1 skipped\./)).toBeVisible();
    await expect(page.getByRole('cell', { name: newEmail, exact: true })).toBeVisible();
    await expect(page.getByRole('dialog').getByText(existing)).toHaveCount(0); // existing accounts are not issued new credentials
    await page.getByRole('button', { name: 'I saved these' }).click();
  });

  test('admin resets a user\u2019s temporary password', async ({ page }) => {
    const email = unique('resettarget');
    await signIn(page, 'admin@wmsu.edu.ph');
    await page.goto('/#/new-professor');
    await page.getByLabel('First name').fill('Reset');
    await page.getByLabel('Last name').fill('Target');
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Create account' }).click();
    const firstPassword = (await page.locator('code').first().innerText()).trim();
    await page.getByRole('button', { name: 'I saved these' }).click();
    await page.goto('/#/users');
    await page.getByLabel('Search').fill(email);
    await page.locator('tr', { hasText: email }).getByLabel('Actions').click();
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page.getByText('Temporary passwords — save these now')).toBeVisible();
    const secondPassword = (await page.locator('code').first().innerText()).trim();
    expect(secondPassword.length).toBeGreaterThan(0);
    expect(secondPassword).not.toBe(firstPassword);
  });

  test('admin deactivates and reactivates several accounts at once', async ({ page }) => {
    const tag = `bulk${Date.now()}`;
    await signIn(page, 'admin@wmsu.edu.ph');
    for (const n of [1, 2]) {
      const res = await call(page, 'POST', '/admin/users', { first_name: 'Bulk', last_name: `Person ${n}`, email: `${tag}.${n}@wmsu.edu.ph`, role: 'professor' });
      expect(res.status).toBe(201);
    }
    await page.goto('/#/users');
    await expect(page.getByRole('row', { name: /admin@wmsu/ }).getByRole('checkbox')).toHaveCount(0);
    await page.getByLabel('Search').fill(tag);
    const rows = page.locator('tbody tr');
    await expect(rows).toHaveCount(2);
    for (const [action, badge] of [['Deactivate', 'inactive'], ['Reactivate', 'active']]) {
      await page.getByLabel('Select all students and professors shown').check();
      await expect(page.getByText('2 selected')).toBeVisible();
      await page.getByRole('button', { name: `${action} selected` }).click();
      await page.getByRole('dialog').getByRole('button', { name: `${action} 2 accounts` }).click();
      await expect(page.getByText(`2 accounts ${action.toLowerCase()}d.`)).toBeVisible();
      await expect(rows.locator('.badge', { hasText: new RegExp(`^${badge}$`) })).toHaveCount(2);
    }
  });

  test('admin creates a program and toggles it active/inactive', async ({ page }) => {
    const code = `T${Date.now().toString().slice(-6)}`;
    await signIn(page, 'admin@wmsu.edu.ph');
    await page.goto('/#/academics');
    await page.getByRole('button', { name: 'Add program' }).click();
    await page.getByLabel('Program code').fill(code);
    await page.getByLabel('Program name').fill('Temporary Test Program');
    await page.getByRole('button', { name: 'Save program' }).click();
    await expect(page.getByText('Program created.')).toBeVisible();
    const row = page.locator('li', { hasText: code });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Deactivate' }).click();
    await expect(page.getByText('Program updated.')).toBeVisible();
    await expect(row.getByRole('button', { name: 'Activate' })).toBeVisible();
  });

  test('admin creates and deletes a section', async ({ page }) => {
    const name = `Z${Date.now().toString().slice(-4)}`;
    await signIn(page, 'admin@wmsu.edu.ph');
    await page.goto('/#/academics');
    const program = page.locator('.program').filter({ has: page.getByRole('heading', { name: 'BSCS', exact: true }) });
    await program.getByRole('button', { name: 'Add section' }).click();
    await page.getByLabel('Section name').fill(name);
    await page.getByRole('button', { name: 'Save section' }).click();
    await expect(page.getByText('Section created.')).toBeVisible();
    const row = program.locator('.section-tag', { hasText: name });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Delete section' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete section' }).click();
    await expect(page.getByText('Section deleted.')).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  test('admin creates and closes an academic term without disturbing the current one', async ({ page }) => {
    const startYear = 2030 + Math.floor(Math.random() * 80);
    const schoolYear = `${startYear}-${startYear + 1}`;
    await signIn(page, 'admin@wmsu.edu.ph');
    await page.goto('/#/academics');
    const currentTerm = page.locator('li').filter({ has: page.getByText('Current', { exact: true }) }).locator('strong');
    const currentBefore = await currentTerm.innerText();
    await page.getByRole('button', { name: 'Add term' }).click();
    await page.getByLabel('School year').fill(schoolYear);
    await page.getByRole('combobox', { name: 'Semester', exact: true }).selectOption('Summer');
    await page.getByLabel('Make this the current term').uncheck();
    await page.getByRole('button', { name: 'Save term' }).click();
    await expect(page.getByText('Academic term created.')).toBeVisible();
    const row = page.locator('li', { hasText: schoolYear });
    await expect(row).toBeVisible();
    // The shared current term (used by every other spec) must be unaffected.
    await expect(currentTerm).toHaveText(currentBefore);
    await row.getByRole('button', { name: `Close ${schoolYear} Summer` }).click();
    await expect(page.getByText('Term closed.')).toBeVisible();
    await expect(row).toContainText('Closed');
  });
});

// Professor roster import/export and enrollment decisions (CodeRoom-reviewed items 10 and 11).
test.describe('professor roster and enrollment workflows', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'Roster workflows run once, on desktop.');
  });

  test('professor rejects an enrollment request', async ({ browser }) => {
    const prof = await (await browser.newContext()).newPage();
    await signIn(prof, 'prof2@wmsu.edu.ph');
    const { body: made } = await call(prof, 'POST', '/rooms', { name: `Reject-test ${Date.now()}`, subject_code: 'CS 190', section_id: 1, term_id: 2 });
    const roomId = made.room.room_id;
    // student3 is a seeded account not used by the other specs' room workflows.
    const student = await (await browser.newContext()).newPage();
    await signIn(student, 'student3@wmsu.edu.ph');
    await call(student, 'POST', '/rooms/join', { join_code: made.room.join_code });

    await prof.goto(`/#/class/${roomId}/people`);
    await expect(prof.getByText('1 pending')).toBeVisible();
    await prof.getByRole('button', { name: 'Reject' }).click();
    await expect(prof.getByText('0 pending')).toBeVisible();
    const { body: detail } = await call(student, 'GET', `/rooms/${roomId}`);
    expect(detail.enrollment_status).toBe('rejected');
  });

  test('professor imports a roster with one shared temporary password and student changes it in the blocking modal', async ({ browser }) => {
    const prof = await (await browser.newContext()).newPage();
    await signIn(prof, 'prof2@wmsu.edu.ph');
    const { body: made } = await call(prof, 'POST', '/rooms', { name: `Roster-test ${Date.now()}`, subject_code: 'CS 191', section_id: 1, term_id: 2 });
    const studentId = `2026-${Math.floor(Math.random() * 90000 + 10000)}`;
    const secondStudentId = `2026-${Math.floor(Math.random() * 90000 + 10000)}`;
    const email = unique('roster-student');
    const secondEmail = unique('roster-student-two');
    const imported = await call(prof, 'POST', `/rooms/${made.room.room_id}/roster/import`, {
      users: [
        { first_name: 'First', last_name: 'Student', email, student_number: studentId },
        { first_name: 'Second', last_name: 'Student', email: secondEmail, student_number: secondStudentId },
      ],
    });
    expect(imported.status).toBe(201);
    expect(imported.body.created).toHaveLength(2);
    const temporaryPassword = imported.body.created[0].temporary_password;
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect(imported.body.created[1].temporary_password).toBe(temporaryPassword);

    const student = await (await browser.newContext()).newPage();
    await student.goto('/#signin');
    await student.getByLabel('School email or Student ID').fill(studentId);
    await student.locator('input[autocomplete="current-password"]').fill(temporaryPassword);
    await student.getByRole('button', { name: 'Sign in', exact: true }).last().click();
    const dialog = student.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Change your temporary password' })).toBeVisible();
    await dialog.getByLabel('Temporary password').fill(temporaryPassword);
    await dialog.getByLabel('New password', { exact: true }).fill('Student-New-123');
    await dialog.getByLabel('Confirm new password', { exact: true }).fill('Student-New-123');
    await dialog.getByRole('button', { name: 'Change password' }).click();
    await expect(student.getByRole('dialog')).toHaveCount(0);
    const session = await call(student, 'GET', '/me');
    expect(session.body.user.must_change_password).toBe(false);
    const rooms = await call(student, 'GET', '/rooms');
    expect(rooms.body.rooms.some((room) => room.room_id === made.room.room_id)).toBe(true);
  });

});


test('professor imports a CSV roster through the classroom UI and the student gets active access after changing the temporary password', async ({ browser }, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'The full CSV-to-login workflow runs once, on desktop.');
  const prof = await (await browser.newContext()).newPage();
  await signIn(prof, 'prof2@wmsu.edu.ph');
  const { body: made } = await call(prof, 'POST', '/rooms', {
    name: `CSV roster UI ${Date.now()}`, subject_code: 'CS 192', section_id: 1, term_id: 2,
  });
  const roomId = made.room.room_id;
  const studentId = `2026-${Date.now().toString().slice(-5)}`;
  const email = unique('csv-ui-student');

  await prof.goto(`/#/class/${roomId}`);
  await prof.getByRole('button', { name: /^Students/ }).click();
  await prof.getByRole('button', { name: 'Import students' }).click();
  const csv = `first_name,last_name,email,student_number\nMara,CSV,${email},${studentId}\n`;
  await prof.setInputFiles('input[type="file"]', {
    name: 'class-roster.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8'),
  });
  await prof.getByRole('button', { name: 'Import roster' }).click();
  const passwordDialog = prof.getByRole('dialog');
  await expect(passwordDialog.getByRole('heading', { name: 'Shared temporary password — save this now' })).toBeVisible();
  const temporaryPassword = (await passwordDialog.locator('code').innerText()).trim();
  expect(temporaryPassword.length).toBeGreaterThanOrEqual(12);
  await passwordDialog.getByRole('button', { name: 'I saved this' }).click();

  const student = await (await browser.newContext()).newPage();
  await student.goto('/#signin');
  await student.getByLabel('School email or Student ID').fill(studentId);
  await student.locator('input[autocomplete="current-password"]').fill(temporaryPassword);
  await student.getByRole('button', { name: 'Sign in', exact: true }).last().click();

  const changeDialog = student.getByRole('dialog');
  await expect(changeDialog.getByRole('heading', { name: 'Change your temporary password' })).toBeVisible();
  await student.keyboard.press('Escape');
  await expect(changeDialog).toBeVisible();
  const blocked = await call(student, 'GET', '/rooms');
  expect(blocked.status).toBe(403);
  expect(blocked.body.code).toBe('password_change_required');

  await changeDialog.getByLabel('Temporary password').fill(temporaryPassword);
  await changeDialog.getByLabel('New password', { exact: true }).fill('Student-New-456');
  await changeDialog.getByLabel('Confirm new password', { exact: true }).fill('Student-New-456');
  await changeDialog.getByRole('button', { name: 'Change password' }).click();
  await expect(student.getByRole('dialog')).toHaveCount(0);

  const detail = await call(student, 'GET', `/rooms/${roomId}`);
  expect(detail.status).toBe(200);
  expect(detail.body.enrollment_status).toBe('active');
  await student.goto(`/#/class/${roomId}`);
  await expect(student.getByRole('heading', { level: 1, name: made.room.name })).toBeVisible();
});

test('professor can disable and re-enable a student from the classroom roster', async ({ browser }, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'Enrollment management UI runs once, on desktop.');
  const prof = await (await browser.newContext()).newPage();
  await signIn(prof, 'prof2@wmsu.edu.ph');
  const { body: made } = await call(prof, 'POST', '/rooms', {
    name: `Enrollment toggle ${Date.now()}`, subject_code: 'CS 193', section_id: 1, term_id: 2,
  });
  const roomId = made.room.room_id;
  const email = unique('enrollment-toggle');
  const imported = await call(prof, 'POST', `/rooms/${roomId}/roster/import`, { users: [{
    first_name: 'Toggle', last_name: 'Student', email, student_number: `2026-${Date.now().toString().slice(-5)}`,
  }] });
  expect(imported.status).toBe(201);

  await prof.goto(`/#/class/${roomId}`);
  await prof.getByRole('button', { name: /Students/ }).click();
  const studentRow = prof.locator('tr', { hasText: email });
  await expect(studentRow.getByText('Active')).toBeVisible();
  await studentRow.getByLabel('Actions').click();
  await prof.getByRole('button', { name: 'Disable student' }).click();
  await prof.getByRole('button', { name: 'Disable student', exact: true }).last().click();
  await expect(studentRow.getByText('Disabled')).toBeVisible();

  await studentRow.getByLabel('Actions').click();
  await prof.getByRole('button', { name: 'Re-enable student' }).click();
  await prof.getByRole('button', { name: 'Re-enable student', exact: true }).last().click();
  await expect(studentRow.getByText('Active')).toBeVisible();
  const finalEnrollment = await call(prof, 'GET', `/rooms/${roomId}/enrollments?status=active`);
  expect(finalEnrollment.body.enrollments.some((enrollment) => enrollment.email === email)).toBe(true);
});
