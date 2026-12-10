import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const emulator = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'}`;
const codesUrl = `${emulator}/emulator/v1/projects/demo-worktimer-v2/oobCodes`;
const password = 'worktimer-demo-password-A1';
const changed = 'worktimer-demo-password-B2';

const emailAddress = () => `test-${crypto.randomUUID()}@example.test`;
const accountButton = (page: Page) => page.getByRole('button', { name: /^(Account|My profile)$/ });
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
  await expect(accountDialog(page).getByRole('alert')).toHaveCount(0);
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
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await saveShift(page, 'Account A offline shift');
  await accountButton(page).click();
  const dialog = accountDialog(page);
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(dialog.getByText('Pending changes: 2.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('Guest shift', { exact: true })).toBeVisible();
  await expect(page.getByText('Account A shift', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Account A offline shift', { exact: true })).toHaveCount(0);

  await context.setOffline(false);
  await authenticate(page, 'Create account', second);
  await saveShift(page, 'Account B shift');
  await expect(page.getByText('Account A shift', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Account A offline shift', { exact: true })).toHaveCount(0);
  await signOut(page, true);
  await authenticate(page, 'Sign in', first);
  await expect(page.getByText('Account A shift', { exact: true })).toBeVisible();
  await expect(page.getByText('Account A offline shift', { exact: true })).toBeVisible();
  await expect(page.getByText('Account B shift', { exact: true })).toHaveCount(0);
  await accountButton(page).click();
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(dialog.getByText('Pending changes: 2.')).toBeVisible();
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
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).click();

  await authenticate(page, 'Sign in', email, changed);
  await accountButton(page).click();
  await dialog.getByRole('button', { name: 'Change password' }).click();
  const currentField = dialog.getByLabel('Current password', { exact: true });
  const newField = dialog.getByLabel('New password', { exact: true });
  await currentField.fill(changed);
  await newField.fill(password);
  await expect(currentField).toHaveAttribute('type', 'password');
  await expect(newField).toHaveAttribute('type', 'password');
  await dialog.getByRole('button', { name: 'Show current password' }).click();
  await expect(currentField).toHaveAttribute('type', 'text');
  await expect(newField).toHaveAttribute('type', 'password');
  await dialog.getByRole('button', { name: 'Show new password' }).click();
  await expect(newField).toHaveAttribute('type', 'text');
  await dialog.getByRole('button', { name: 'Hide new password' }).click();
  await dialog.getByRole('button', { name: 'Hide current password' }).click();
  await expect(currentField).toHaveValue(changed);
  await expect(newField).toHaveValue(password);
  await dialog.locator('button[type=submit]').click();
  await expect(dialog.getByRole('status')).toHaveText('Password changed.');
  await dialog.getByRole('button', { name: 'Change password' }).click();
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await expect(currentField).toHaveAttribute('type', 'password');
  await expect(newField).toHaveAttribute('type', 'password');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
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
  await dialog.getByRole('button', { name: 'Create account' }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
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

test('both guest team actions open authentication and signed-in users see the team status', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('.sidebar').getByRole('button', { name: 'Account' })).toHaveText(
    'WorkTimer',
  );
  await page.getByRole('link', { name: 'Teams', exact: true }).click();
  const create = page.getByRole('button', { name: 'Create team', exact: true });
  const join = page.getByRole('button', { name: 'Join team', exact: true });
  const dialog = accountDialog(page);
  await expect(create).toBeEnabled();
  await create.click();
  await expect(dialog.getByRole('button', { name: 'Sign in', exact: true }).first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(join).toBeEnabled();
  await join.click();
  await dialog.getByRole('button', { name: 'Create account', exact: true }).click();
  await dialog.getByLabel('Email', { exact: true }).fill(emailAddress());
  await dialog.getByLabel('Password', { exact: true }).fill(password);
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/#\/teams$/);
  await expect(
    page.getByText('Creating and joining teams will be available at a later stage.'),
  ).toBeVisible();
  await expect(create).toBeDisabled();
  await expect(join).toBeDisabled();
  await expect(page.locator('.sidebar').getByRole('button', { name: 'My profile' })).toHaveText(
    'My profile',
  );
});

test('the resend notification disappears when verification changes in the open dialog', async ({
  page,
  request,
}) => {
  const email = emailAddress();
  await page.goto('./');
  await authenticate(page, 'Create account', email);
  await findCode(request, email, 'VERIFY_EMAIL');
  await page.clock.setFixedTime(new Date(Date.now() + 61_000));
  await accountButton(page).click();
  const dialog = accountDialog(page);
  await dialog.getByRole('button', { name: 'Resend verification email' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Verification email sent.');
  const code = await findCode(request, email, 'VERIFY_EMAIL');
  await applyCode(request, 'update', { oobCode: code });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(dialog.getByText(/Email verified/)).toBeVisible();
  await expect(dialog.getByRole('status')).toHaveCount(0);
});

const passwordLayouts = [
  {
    name: 'desktop in English',
    locale: 'en-GB',
    viewport: { width: 1280, height: 800 },
    teams: 'Teams',
    join: 'Join team',
    account: 'Account',
    profile: 'My profile',
    unavailable: 'Creating and joining teams will be available at a later stage.',
    email: 'Email',
    password: 'Password',
    signIn: 'Sign in',
    register: 'Create account',
    show: 'Show password',
    hide: 'Hide password',
  },
  {
    name: 'mobile in Russian',
    locale: 'ru-RU',
    viewport: { width: 360, height: 800 },
    teams: 'Команды',
    join: 'Вступить в команду',
    account: 'Аккаунт',
    profile: 'Мой профиль',
    unavailable: 'Создание команд и вступление в них станут доступны позже.',
    email: 'Электронная почта',
    password: 'Пароль',
    signIn: 'Войти',
    register: 'Создать аккаунт',
    show: 'Показать пароль',
    hide: 'Скрыть пароль',
  },
];

for (const layout of passwordLayouts) {
  test.describe(layout.name, () => {
    test.use({ locale: layout.locale, viewport: layout.viewport });

    test('password controls preserve form values and fit in both themes', async ({ page }) => {
      await page.goto('./');
      await page.getByRole('link', { name: layout.teams, exact: true }).click();
      await page.getByRole('button', { name: layout.join, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: layout.account, exact: true });
      const emailField = dialog.getByLabel(layout.email, { exact: true });
      const field = dialog.getByLabel(layout.password, { exact: true });
      const show = dialog.getByRole('button', { name: layout.show, exact: true });
      const hide = dialog.getByRole('button', { name: layout.hide, exact: true });
      const email = emailAddress();
      await emailField.fill(email);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        expect(await dialog.evaluate((element) => getComputedStyle(element).colorScheme)).toBe(
          colorScheme,
        );
        expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
          true,
        );
        for (const mode of [layout.signIn, layout.register]) {
          await dialog.getByRole('button', { name: mode, exact: true }).first().click();
          await expect(field).toHaveAttribute('type', 'password');
          await field.fill(password);
          const box = await show.boundingBox();
          expect(box?.width).toBeGreaterThanOrEqual(44);
          expect(box?.height).toBeGreaterThanOrEqual(44);
          await field.press('Tab');
          await expect(show).toBeFocused();
          await page.keyboard.press('Space');
          await expect(field).toHaveAttribute('type', 'text');
          await expect(hide).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(field).toHaveAttribute('type', 'password');
          await expect(field).toHaveValue(password);
          await expect(emailField).toHaveValue(email);
          await expect(dialog).toBeVisible();
          await expect(dialog.getByRole('alert')).toHaveCount(0);
        }
      }
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('button', { name: layout.profile, exact: true })).toHaveText(
        layout.profile,
      );
      await expect(page.getByText(layout.unavailable, { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        layout.viewport.width,
      );
    });
  });
}
