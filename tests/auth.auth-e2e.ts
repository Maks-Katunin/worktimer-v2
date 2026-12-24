import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const emulator = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'}`;
const codesUrl = `${emulator}/emulator/v1/projects/demo-worktimer-v2/oobCodes`;
const password = 'worktimer-demo-password-A1';
const changed = 'worktimer-demo-password-B2';

const emailAddress = () => `test-${crypto.randomUUID()}@example.test`;
const accountButton = (page: Page) => page.getByRole('button', { name: /^(Account|My profile)$/ });
const accountDialog = (page: Page) => page.getByRole('dialog', { name: 'Account', exact: true });
const accountSecurity = (page: Page) => page.getByRole('region', { name: 'Account and security' });
const signOutDialog = (page: Page) => page.getByRole('dialog', { name: 'Sign out', exact: true });

async function dismissInvitation(page: Page, label = 'Later') {
  await page.getByRole('button', { name: label, exact: true }).click();
}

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
  if (mode === 'Create account') await dismissInvitation(page);
  await expect(page.getByRole('heading', { name: 'Work overview' })).toBeVisible();
}

async function saveShift(page: Page, note: string) {
  await page.getByRole('button', { name: 'Add work day' }).click();
  const editor = page.getByRole('dialog', { name: 'Add work day', exact: true });
  await editor.getByLabel('Start time', { exact: true }).fill('0701');
  await editor.getByLabel('End time', { exact: true }).fill('1701');
  await editor.getByRole('textbox', { name: 'Note' }).fill(note);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Work day saved.' })).toBeVisible();
  await expect(editor).toBeHidden();
}

async function signOut(page: Page, pending = false) {
  await accountButton(page).click();
  await accountSecurity(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  if (pending) {
    const dialog = signOutDialog(page);
    await expect(dialog.getByText(/Your shifts and pending changes stay/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  }
  await expect(accountSecurity(page)).toBeHidden();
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
  await expect(accountSecurity(page).getByText(/Verify your email/)).toBeVisible();
  await accountSecurity(page).getByRole('button', { name: 'Resend verification email' }).click();
  await expect(accountSecurity(page).getByRole('alert')).toHaveText(
    'Please wait before trying again.',
  );
  await applyCode(request, 'update', { oobCode: code });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(accountSecurity(page).getByText(/Email verified/)).toBeVisible();
  await expect(accountSecurity(page).getByRole('alert')).toHaveCount(0);
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.reload();
  await expect(page.getByText('Unverified local shift', { exact: true })).toBeVisible();
  await accountButton(page).click();
  await expect(accountSecurity(page).getByText(/Email verified/)).toBeVisible();
});

test('offline reload and offline sign-out keep guest and two accounts separate', async ({
  page,
  context,
}) => {
  const first = emailAddress();
  const second = emailAddress();
  const history = page.getByRole('region', { name: 'Recorded shifts', exact: true });
  const period = page.getByRole('combobox', { name: 'Period', exact: true });
  const guestShift = history.getByText('Guest shift', { exact: true });
  const firstShift = history.getByText('Account A shift', { exact: true });
  const offlineShift = history.getByText('Account A offline shift', { exact: true });
  const secondShift = history.getByText('Account B shift', { exact: true });
  const openHistory = async () => {
    await page.getByRole('link', { name: 'Journal', exact: true }).click();
    await expect(period).toHaveValue('all');
  };

  await page.goto('./');
  await saveShift(page, 'Guest shift');
  await authenticate(page, 'Create account', first);
  await openHistory();
  await expect(history.getByRole('heading', { name: 'No matching shifts' })).toBeVisible();
  await saveShift(page, 'Account A shift');
  await expect(firstShift).toBeVisible();
  await expect(guestShift).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await expect(accountButton(page)).toHaveAccessibleName('My profile');
  await expect(period).toHaveValue('all');
  await expect(firstShift).toBeVisible();
  await expect(guestShift).toHaveCount(0);
  await saveShift(page, 'Account A offline shift');
  await expect(offlineShift).toBeVisible();

  await accountButton(page).click();
  await expect(accountSecurity(page).getByText(first, { exact: true })).toBeVisible();
  const dialog = signOutDialog(page);
  await accountSecurity(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(dialog.getByText('Pending changes: 2.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(accountButton(page)).toHaveAccessibleName('Account');
  await openHistory();
  await expect(guestShift).toBeVisible();
  await expect(firstShift).toHaveCount(0);
  await expect(offlineShift).toHaveCount(0);

  await context.setOffline(false);
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await authenticate(page, 'Create account', second);
  await openHistory();
  await saveShift(page, 'Account B shift');
  await expect(secondShift).toBeVisible();
  await expect(firstShift).toHaveCount(0);
  await expect(offlineShift).toHaveCount(0);
  await expect(guestShift).toHaveCount(0);
  await signOut(page, true);
  await authenticate(page, 'Sign in', first);
  await openHistory();
  await expect(firstShift).toBeVisible();
  await expect(offlineShift).toBeVisible();
  await expect(secondShift).toHaveCount(0);
  await expect(guestShift).toHaveCount(0);
  await accountButton(page).click();
  await accountSecurity(page).getByRole('button', { name: 'Sign out', exact: true }).click();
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
  await expect(dialog.getByLabel('Email', { exact: true })).toHaveAttribute(
    'autocomplete',
    'username',
  );
  await expect(dialog.getByLabel('Password', { exact: true })).toHaveAttribute(
    'autocomplete',
    'current-password',
  );
  await dialog.getByRole('button', { name: 'Reset password', exact: true }).click();
  await expect(dialog.getByLabel('Email', { exact: true })).toHaveAttribute(
    'autocomplete',
    'email',
  );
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
  await accountSecurity(page).getByRole('button', { name: 'Change password' }).click();
  const passwordDialog = page.getByRole('dialog', { name: 'Change password' });
  const identity = passwordDialog.getByLabel('Email', { exact: true });
  const currentField = passwordDialog.getByLabel('Current password', { exact: true });
  const newField = passwordDialog.getByLabel('New password', { exact: true });
  await expect(identity).toHaveValue(email);
  await expect(identity).toHaveAttribute('autocomplete', 'username');
  await expect(identity).not.toBeEditable();
  await expect(currentField).toHaveAttribute('autocomplete', 'current-password');
  await expect(newField).toHaveAttribute('autocomplete', 'new-password');
  await currentField.fill('incorrect-current-password');
  await newField.fill(password);
  await passwordDialog.locator('button[type=submit]').click();
  await expect(passwordDialog.getByRole('alert')).toHaveText('The email or password is incorrect.');
  await expect(passwordDialog).toBeVisible();
  await expect(identity).toHaveValue(email);
  await expect(newField).toHaveValue(password);
  await currentField.fill(changed);
  await newField.fill(password);
  await expect(currentField).toHaveAttribute('type', 'password');
  await expect(newField).toHaveAttribute('type', 'password');
  await passwordDialog.getByRole('button', { name: 'Show current password' }).click();
  await expect(currentField).toHaveAttribute('type', 'text');
  await expect(newField).toHaveAttribute('type', 'password');
  await passwordDialog.getByRole('button', { name: 'Show new password' }).click();
  await expect(newField).toHaveAttribute('type', 'text');
  await passwordDialog.getByRole('button', { name: 'Hide new password' }).click();
  await passwordDialog.getByRole('button', { name: 'Hide current password' }).click();
  await expect(currentField).toHaveValue(changed);
  await expect(newField).toHaveValue(password);
  // A password manager can fill a native form without dispatching a React input event.
  await newField.evaluate((input: HTMLInputElement, value) => {
    input.value = value;
  }, changed + '-updated');
  await passwordDialog.locator('button[type=submit]').click();
  await expect(accountSecurity(page).getByRole('status')).toHaveText('Password changed.');
  await accountSecurity(page).getByRole('button', { name: 'Change password' }).click();
  await expect(passwordDialog.getByRole('status')).toHaveCount(0);
  await expect(currentField).toHaveAttribute('type', 'password');
  await expect(newField).toHaveAttribute('type', 'password');
  await expect(currentField).toHaveValue('');
  await expect(newField).toHaveValue('');
  await passwordDialog.getByRole('button', { name: 'Cancel' }).click();
  await signOut(page);
  await accountButton(page).click();
  await dialog.getByLabel('Email', { exact: true }).evaluate((input: HTMLInputElement, value) => {
    input.value = value;
  }, email);
  await dialog
    .getByLabel('Password', { exact: true })
    .evaluate((input: HTMLInputElement, value) => {
      input.value = value;
    }, changed + '-updated');
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toBeHidden();
  await expect(accountButton(page)).toHaveText('My profile');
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
  await expect(accountSecurity(otherTab).getByText(email, { exact: true })).toBeVisible();

  const device = await browser.newContext();
  try {
    const otherDevice = await device.newPage();
    await otherDevice.goto(page.url());
    await authenticate(otherDevice, 'Sign in', email);
    await signOut(page);
    await expect(accountSecurity(otherTab)).toBeHidden();
    await accountButton(otherDevice).click();
    await expect(accountSecurity(otherDevice).getByText(email, { exact: true })).toBeVisible();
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
  await dismissInvitation(page);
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

test('the resend notification disappears when verification changes on the profile', async ({
  page,
  request,
}) => {
  const email = emailAddress();
  await page.goto('./');
  await authenticate(page, 'Create account', email);
  await findCode(request, email, 'VERIFY_EMAIL');
  await page.clock.setFixedTime(new Date(Date.now() + 61_000));
  await accountButton(page).click();
  const security = accountSecurity(page);
  await security.getByRole('button', { name: 'Resend verification email' }).click();
  await expect(security.getByRole('status')).toHaveText('Verification email sent.');
  const code = await findCode(request, email, 'VERIFY_EMAIL');
  await applyCode(request, 'update', { oobCode: code });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(security.getByText(/Email verified/)).toBeVisible();
  await expect(security.getByRole('status')).toHaveCount(0);
});

test('a manual verification check announces the pending result and then confirmation', async ({
  page,
  request,
}) => {
  const email = emailAddress();
  await page.goto('./');
  await authenticate(page, 'Create account', email);
  await accountButton(page).click();
  const security = accountSecurity(page);
  const check = security.getByRole('button', { name: 'Check verification' });
  await check.click();
  await expect(security.getByRole('status')).toContainText('Your email is not verified yet.');

  const code = await findCode(request, email, 'VERIFY_EMAIL');
  await applyCode(request, 'update', { oobCode: code });
  await check.click();
  await expect(security.getByRole('status')).toHaveText('Your email address has been verified.');
  await expect(check).toHaveCount(0);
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
      await dismissInvitation(page, layout.locale.startsWith('ru') ? 'Позже' : 'Later');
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

test('profile onboarding, editing, navigation, and same-UID offline recovery', async ({
  page,
  context,
}) => {
  const email = emailAddress();
  await page.goto('./');
  await accountButton(page).click();
  const register = accountDialog(page);
  await register.getByRole('button', { name: 'Create account', exact: true }).click();
  await register.getByLabel('Email', { exact: true }).fill(email);
  await register.getByLabel('Password', { exact: true }).fill(password);
  await register.locator('button[type=submit]').click();
  await page.getByRole('button', { name: 'Set up my profile' }).click();
  await expect(page).toHaveURL(/#\/profile$/);
  await page.getByRole('button', { name: 'Edit personal details' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit personal details' });
  await editor.getByRole('textbox', { name: 'First name' }).fill('Лада');
  await editor.getByRole('textbox', { name: 'Last name' }).fill('Example');
  await editor.getByLabel('Date of birth').fill('2999-03-01');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor.getByRole('alert')).toBeVisible();
  await editor.getByLabel('Date of birth').fill('2000-02-29');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Лада', exact: true }).locator('.brand-name'),
  ).toHaveText('Лада');
  await expect(page.locator('.personal-details time')).toHaveAttribute('datetime', '2000-02-29');
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Make WorkTimer yours' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Лада', exact: true })).toBeVisible();

  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Work overview' })).toBeVisible();
  await page.goForward();
  await expect(accountSecurity(page)).toBeVisible();

  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Edit personal details' }).click();
  await editor.getByRole('textbox', { name: 'Last name' }).fill('Offline example');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  await accountSecurity(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(signOutDialog(page).getByText('Pending changes: 2.')).toBeVisible();
  await signOutDialog(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(accountButton(page)).toHaveText('WorkTimer');
  await expect(page.getByText('Offline example')).toHaveCount(0);

  await context.setOffline(false);
  await authenticate(page, 'Sign in', email);
  await page.getByRole('button', { name: 'Лада', exact: true }).click();
  await expect(page.getByText('Offline example', { exact: true })).toBeVisible();
});

test('a long profile name truncates inside the desktop sidebar and an empty name restores the fallback', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1050, height: 700 });
  await page.goto('./');
  await authenticate(page, 'Create account', emailAddress());
  await accountButton(page).click();
  const edit = page.getByRole('button', { name: 'Edit personal details' });
  const editor = page.getByRole('dialog', { name: 'Edit personal details' });
  const firstName = editor.getByRole('textbox', { name: 'First name' });
  const name = 'Өмүрбек'.repeat(11);
  await edit.click();
  await firstName.fill(name);
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  const brand = page.locator('.sidebar > .brand');
  const nameLabel = brand.locator('.brand-name');
  await expect(brand).toHaveAccessibleName(name);
  await expect(nameLabel).toHaveCSS('text-overflow', 'ellipsis');
  expect(
    await nameLabel.evaluate((label) => {
      const sidebar = label.closest('.sidebar')!.getBoundingClientRect();
      return (
        label.scrollWidth > label.clientWidth &&
        label.getBoundingClientRect().right <= sidebar.right
      );
    }),
  ).toBe(true);

  await edit.click();
  await firstName.fill('');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  await expect(brand).toHaveAccessibleName('My profile');
});

test('landscape avatar dialog supports bilingual live search, keyboard upload and offline flags', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 760, height: 390 });
  await page.goto('./');
  await authenticate(page, 'Create account', emailAddress());
  await accountButton(page).click();
  await page.getByRole('button', { name: 'Change avatar' }).click();
  const picker = page.getByRole('dialog', { name: 'Change avatar' });
  const category = picker.getByRole('combobox', { name: 'Avatar categories' });
  await category.selectOption('country');
  const search = picker.getByRole('searchbox');
  await search.pressSequentially('kyrg');
  await expect(picker.getByRole('button', { name: 'Kyrgyzstan', exact: true })).toBeVisible();
  await search.fill('кыр');
  await expect(picker.getByRole('button', { name: 'Kyrgyzstan', exact: true })).toBeVisible();
  await search.fill('GB');
  await expect(picker.getByRole('button', { name: 'United Kingdom', exact: true })).toBeVisible();
  await search.fill('');
  const grid = picker.locator('.avatar-grid');
  expect(await grid.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(picker.getByRole('button', { name: 'Save', exact: true })).toBeInViewport();
  await expect(picker.getByRole('button', { name: 'Cancel', exact: true })).toBeInViewport();

  const upload = picker.getByRole('button', { name: 'Choose photo' });
  await upload.focus();
  await expect(upload).toBeFocused();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 5000 }),
    upload.press('Enter'),
  ]);
  await chooser.setFiles({
    name: 'unsupported.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg/>'),
  });
  await expect(picker.getByRole('alert')).toContainText('Choose a JPEG, PNG, or WebP image');

  const file = picker.locator('input[type=file]');
  const preview = picker.getByRole('img', { name: 'Avatar preview' });
  for (const format of ['jpeg', 'png', 'webp']) {
    const photo = await page.evaluate((mimeType) => {
      const canvas = document.createElement('canvas');
      canvas.width = 80;
      canvas.height = 60;
      const drawing = canvas.getContext('2d')!;
      drawing.fillStyle = 'teal';
      drawing.fillRect(0, 0, 80, 60);
      return canvas.toDataURL(mimeType);
    }, `image/${format}`);
    expect(photo).toMatch(new RegExp(`^data:image/${format};base64,`));
    await file.setInputFiles({
      name: `synthetic.${format}`,
      mimeType: `image/${format}`,
      buffer: Buffer.from(photo.split(',')[1], 'base64'),
    });
    await expect(preview).toBeVisible();
    await expect(picker.getByRole('alert')).toHaveCount(0);
    await expect(picker.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  }
  const previewSize = (await preview.boundingBox())!;
  expect(previewSize.width).toBeGreaterThan(100);
  expect(previewSize.width).toEqual(previewSize.height);
  await expect(picker.getByRole('button', { name: 'Save', exact: true })).toBeInViewport();
  await expect(picker.getByRole('button', { name: 'Cancel', exact: true })).toBeInViewport();
  await expect(picker.getByRole('slider', { name: 'Zoom' })).toBeVisible();
  await picker.getByRole('slider', { name: 'Zoom' }).press('ArrowRight');
  await picker.getByRole('button', { name: 'Save', exact: true }).click();
  const image = page.locator('.profile-identity img');
  await expect(image).toHaveAttribute('src', /^data:image\/(webp|jpeg);base64,/);
  await expect
    .poll(() =>
      image.evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight]),
    )
    .toEqual([256, 256]);

  await page.getByRole('button', { name: 'Change avatar' }).click();
  await category.selectOption('country');
  await search.fill('KG');
  await picker.getByRole('button', { name: 'Kyrgyzstan', exact: true }).click();
  await picker.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
});

test('verified accounts replicate shifts across independent profiles after an offline save', async ({
  page,
  browser,
  request,
}) => {
  test.skip(!process.env.WORKTIMER_SYNC_E2E, 'Run with the isolated Firestore Emulator.');
  test.setTimeout(55_000);
  const email = emailAddress();
  const calls: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/google.firestore.v1.')) calls.push(request.url());
  });
  await page.goto('./');
  await authenticate(page, 'Create account', email);
  await saveShift(page, 'Created before verification');
  expect(calls).toEqual([]);
  await applyCode(request, 'update', { oobCode: await findCode(request, email, 'VERIFY_EMAIL') });
  await accountButton(page).click();
  await accountSecurity(page).getByRole('button', { name: 'Check verification' }).click();
  await expect(accountSecurity(page).getByText(/Email verified/)).toBeVisible();

  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  const otherTab = await page.context().newPage();
  await otherTab.goto(page.url());
  await expect(otherTab.getByText('Created before verification', { exact: true })).toBeVisible();
  const separate = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/London' });
  try {
    const remote = await separate.newPage();
    await remote.goto(page.url().split('#')[0]);
    await authenticate(remote, 'Sign in', email);
    await remote.getByRole('link', { name: 'Journal', exact: true }).click();
    await expect(remote.getByText('Created before verification', { exact: true })).toBeVisible({
      timeout: 15_000,
    });

    await expect
      .poll(() => remote.evaluate(() => Boolean(navigator.serviceWorker.controller)))
      .toBe(true);
    await separate.setOffline(true);
    await saveShift(remote, 'Saved offline on second device');
    await remote.reload();
    await expect(remote.getByText('Saved offline on second device', { exact: true })).toBeVisible();
    await expect(page.getByText('Saved offline on second device', { exact: true })).toHaveCount(0);
    await separate.setOffline(false);
    await expect(page.getByText('Saved offline on second device', { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      otherTab.getByText('Saved offline on second device', { exact: true }),
    ).toBeVisible();
  } finally {
    await separate.close();
    await otherTab.close();
  }
});
