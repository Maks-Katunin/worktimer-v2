import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const emulator = 'http://127.0.0.1:9099';
const codesUrl = `${emulator}/emulator/v1/projects/demo-worktimer-v2/oobCodes`;
const password = 'worktimer-demo-password-A1';
const changed = 'worktimer-demo-password-B2';

const emailAddress = () => `test-${crypto.randomUUID()}@example.test`;
const accountButton = (page: Page) => page.getByRole('button', { name: 'Account', exact: true });
const accountDialog = (page: Page) => page.getByRole('dialog', { name: 'Account', exact: true });

async function authenticate(
  page: Page,
  mode: 'Sign in' | 'Create account',
  email: string,
  secret = password,
) {
  await accountButton(page).click();
  const dialog = accountDialog(page);
  if (mode === 'Create account')
    await dialog.getByRole('button', { name: mode, exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await dialog.getByLabel('Password', { exact: true }).fill(secret);
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Work overview' })).toBeVisible();
}

async function saveShift(page: Page, note: string) {
  await page.getByRole('button', { name: 'Add work day' }).click();
  await page.getByLabel('Start time', { exact: true }).fill('0701');
  await page.getByLabel('End time', { exact: true }).fill('1701');
  await page.getByRole('textbox', { name: 'Note' }).fill(note);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(note, { exact: true })).toBeVisible();
}

async function signOut(page: Page, pending = false) {
  await accountButton(page).click();
  const dialog = accountDialog(page);
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  if (pending) {
    await expect(dialog.getByText(/Your shifts and pending changes stay/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  }
  await expect(dialog).toBeHidden();
}

async function findCode(request: APIRequestContext, email: string, requestType: string) {
  let code: string | undefined;
  await expect
    .poll(async () => {
      const response = await request.get(codesUrl);
      expect(response.ok()).toBeTruthy();
      const data = (await response.json()) as {
        oobCodes: { email: string; requestType: string; oobCode: string }[];
      };
      code = data.oobCodes.findLast(
        (entry) => entry.email === email && entry.requestType === requestType,
      )?.oobCode;
      return Boolean(code);
    })
    .toBe(true);
  return code!;
}

async function applyCode(
  request: APIRequestContext,
  endpoint: string,
  data: Record<string, string>,
) {
  const response = await request.post(
    `${emulator}/identitytoolkit.googleapis.com/v1/accounts:${endpoint}?key=worktimer-emulator-only`,
    { data },
  );
  expect(response.ok()).toBeTruthy();
}

test('registration keeps local work available and verification is picked up on reconnect', async ({
  page,
  request,
}) => {
  const email = emailAddress();
  await page.goto('./');
  await expect(accountDialog(page)).toBeHidden();
  await authenticate(page, 'Create account', email);
  await saveShift(page, 'Unverified local shift');
  const code = await findCode(request, email, 'VERIFY_EMAIL');
  await accountButton(page).click();
  await expect(accountDialog(page).getByText(/Verify your email/)).toBeVisible();
  await accountDialog(page).getByRole('button', { name: 'Resend verification email' }).click();
  await expect(accountDialog(page).getByRole('alert')).toHaveText(
    'Please wait before trying again.',
  );
  await applyCode(request, 'update', { oobCode: code });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(accountDialog(page).getByText(/Email verified/)).toBeVisible();
  await accountDialog(page).getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect(page.getByText('Unverified local shift', { exact: true })).toBeVisible();
  await accountButton(page).click();
  await expect(accountDialog(page).getByText(/Email verified/)).toBeVisible();
});

test('offline reload and offline sign-out keep guest and two accounts separate', async ({
  page,
  context,
}) => {
  const first = emailAddress();
  const second = emailAddress();
  await page.goto('./');
  await saveShift(page, 'Guest shift');
  await authenticate(page, 'Create account', first);
  await expect(page.getByText('Guest shift', { exact: true })).toHaveCount(0);
  await saveShift(page, 'Account A shift');
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Account A shift', { exact: true })).toBeVisible();
  await accountButton(page).click();
  const dialog = accountDialog(page);
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(dialog.getByText('Pending changes: 1.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('Guest shift', { exact: true })).toBeVisible();
  await expect(page.getByText('Account A shift', { exact: true })).toHaveCount(0);

  await context.setOffline(false);
  await authenticate(page, 'Create account', second);
  await saveShift(page, 'Account B shift');
  await expect(page.getByText('Account A shift', { exact: true })).toHaveCount(0);
  await signOut(page, true);
  await authenticate(page, 'Sign in', first);
  await expect(page.getByText('Account A shift', { exact: true })).toBeVisible();
  await expect(page.getByText('Account B shift', { exact: true })).toHaveCount(0);
  await accountButton(page).click();
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(dialog.getByText('Pending changes: 1.')).toBeVisible();
});

test('password reset conceals account existence and password change reauthenticates', async ({
  page,
  request,
}) => {
  const email = emailAddress();
  await page.goto('./');
  await authenticate(page, 'Create account', email);
  await signOut(page);
  await accountButton(page).click();
  const dialog = accountDialog(page);
  await dialog.getByRole('button', { name: 'Reset password', exact: true }).click();
  for (const address of [emailAddress(), email]) {
    await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill(address);
    await dialog.locator('button[type=submit]').click();
    await expect(dialog.getByRole('status')).toHaveText(/If an account exists/);
  }
  const code = await findCode(request, email, 'PASSWORD_RESET');
  await applyCode(request, 'resetPassword', { oobCode: code, newPassword: changed });
  await dialog.getByRole('button', { name: 'Close' }).click();

  await authenticate(page, 'Sign in', email, changed);
  await accountButton(page).click();
  await dialog.getByRole('button', { name: 'Change password' }).click();
  await dialog.getByLabel('Current password', { exact: true }).fill(changed);
  await dialog.getByLabel('New password', { exact: true }).fill(password);
  await dialog.locator('button[type=submit]').click();
  await expect(dialog.getByRole('status')).toHaveText('Password changed.');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await signOut(page);
  await authenticate(page, 'Sign in', email);
});

test('a failed sign-in leaves guest history usable and reports a localized network error', async ({
  page,
}) => {
  await page.goto('./');
  await saveShift(page, 'Guest during outage');
  await page.route(`${emulator}/**`, (route) => route.abort());
  await accountButton(page).click();
  const dialog = accountDialog(page);
  await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill(emailAddress());
  await dialog.getByLabel('Password', { exact: true }).fill(password);
  await dialog.locator('button[type=submit]').click();
  await expect(dialog.getByRole('alert')).toHaveText(/sign-in service is unavailable/i, {
    timeout: 15_000,
  });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Guest during outage', { exact: true })).toBeVisible();
});

test('tabs share session changes but a separate device signs in independently', async ({
  page,
  context,
  browser,
}) => {
  const email = emailAddress();
  await page.goto('./');
  const otherTab = await context.newPage();
  await otherTab.goto(page.url());
  await authenticate(page, 'Create account', email);
  await accountButton(otherTab).click();
  await expect(accountDialog(otherTab).getByText(email, { exact: true })).toBeVisible();

  const device = await browser.newContext();
  try {
    const otherDevice = await device.newPage();
    await otherDevice.goto(page.url());
    await authenticate(otherDevice, 'Sign in', email);
    await signOut(page);
    await expect(accountDialog(otherTab)).toBeHidden();
    await accountButton(otherDevice).click();
    await expect(accountDialog(otherDevice).getByText(email, { exact: true })).toBeVisible();
  } finally {
    await device.close();
  }
});

test('a revoked user loses access to the account workspace on reconnect', async ({
  page,
  request,
}) => {
  const email = emailAddress();
  await page.goto('./');
  await saveShift(page, 'Available guest history');
  await authenticate(page, 'Create account', email);
  await saveShift(page, 'Local history of revoked account');
  const response = await request.post(
    `${emulator}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=worktimer-emulator-only`,
    {
      data: { email, password, returnSecureToken: true },
    },
  );
  expect(response.ok()).toBeTruthy();
  const { idToken } = (await response.json()) as { idToken: string };
  await applyCode(request, 'delete', { idToken });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Available guest history', { exact: true })).toBeVisible();
  await expect(page.getByText('Local history of revoked account', { exact: true })).toHaveCount(0);
});
