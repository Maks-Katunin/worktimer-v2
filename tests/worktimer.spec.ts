import { expect, test, type Page } from '@playwright/test';
import { phase1Fixtures, seedPhase1Database } from './phase1-fixture';

async function useHoursAndMinutes(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Time display').selectOption('hoursMinutes');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
}

async function fillShift(page: Page, start: string, end: string) {
  await page.getByLabel('Start time', { exact: true }).fill(start);
  await page.getByLabel('End time', { exact: true }).fill(end);
}

test('manual minutes, dynamic breaks, notes, journal, edits, deletion and localization', async ({
  page,
}) => {
  await page.goto('./');
  await useHoursAndMinutes(page);
  await page.getByRole('button', { name: 'Add work day' }).click();
  const start = page.getByLabel('Start time', { exact: true });
  await start.fill('');
  await expect(start).toHaveValue('');
  await expect(start).toBeFocused();
  await expect(start).toHaveAttribute('inputmode', 'numeric');
  await start.pressSequentially('0701');
  await expect(start).toHaveValue('07:01');
  const end = page.getByLabel('End time', { exact: true });
  await end.fill('1730');
  await expect(end).toHaveValue('17:30');
  await end.press('End');
  await end.press('ArrowLeft');
  await end.press('Backspace');
  await expect(end).toHaveValue('17:0');
  await end.pressSequentially('3');
  await expect(end).toHaveValue('17:30');
  await page.getByRole('button', { name: 'Start time · Next 15-minute boundary' }).click();
  await expect(start).toHaveValue('07:15');
  await page.getByRole('button', { name: 'Start time · Previous 15-minute boundary' }).click();
  await expect(start).toHaveValue('07:00');
  await fillShift(page, '07:01', '16:38');
  for (let index = 0; index < 4; index += 1) {
    await page.getByRole('button', { name: 'Add break', exact: true }).click();
  }
  await page.getByRole('group', { name: 'Break 1' }).getByLabel('Label (optional)').fill('Coffee');
  const breakTime = page
    .getByRole('group', { name: 'Break 1' })
    .getByLabel('Break start (optional)', { exact: true });
  await breakTime.fill('1001');
  await expect(breakTime).toHaveValue('10:01');
  await expect(page.getByLabel('Paid break')).toHaveCount(0);
  await page.getByRole('button', { name: 'Move break 1 down' }).click();
  await expect(
    page.getByRole('group', { name: 'Break 2' }).getByLabel('Label (optional)'),
  ).toHaveValue('Coffee');
  await page
    .getByRole('group', { name: 'Break 4' })
    .getByRole('button', { name: 'Subtract 15 minutes' })
    .click();
  await page.getByRole('button', { name: 'Remove break 3' }).click();
  await page.getByRole('textbox', { name: 'Note' }).fill('First line\nSecret Harvest ABC');
  await expect(page.getByText('Calculated work time').locator('..')).toContainText('9:00');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Work day saved.' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^Shift details ·/ }).click();
  const details = page.getByRole('dialog', { name: 'Shift details' });
  await expect(details.getByText('Secret Harvest ABC', { exact: false })).toBeVisible();
  await expect(details.getByText('2 · 0:30', { exact: true })).toBeVisible();
  await expect(details.getByText('9:00', { exact: true })).toBeVisible();
  await details.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('harvest abc');
  await expect(page.getByText('First line', { exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('unmatched');
  await expect(page.getByText('No matching shifts')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('combobox', { name: 'Period', exact: true }).selectOption('day');
  await expect(page.getByText('07:01–16:38')).toBeVisible();
  await page.getByRole('button', { name: 'Previous period' }).click();
  await expect(page.getByText('No matching shifts')).toBeVisible();
  await page.getByRole('button', { name: 'Next period' }).click();
  await page.getByRole('button', { name: /^Shift details ·/ }).click();
  await expect(page.getByRole('dialog', { name: 'Shift details' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: /^Edit ·/ }).click();
  await expect(page.getByRole('dialog', { name: 'Edit work day' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Note' }).fill('Updated note');
  await fillShift(page, '08:01', '16:38');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Updated note')).toBeVisible();
  await page.getByRole('button', { name: 'Add work day' }).click();
  await expect(page.getByLabel('Start time', { exact: true })).toHaveValue('07:01');
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('');
  await expect(
    page.getByRole('group', { name: 'Break 3' }).getByText('0:00', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('link', { name: 'Statistics' }).click();
  await expect(page.getByRole('heading', { name: 'Period totals' })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: '8:00' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Language').selectOption('ru');
  await page.getByLabel('Time display').selectOption('decimal');
  await page.getByLabel('Appearance').selectOption('dark');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Статистика', exact: true })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: '8,00' })).toHaveCount(2);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: 'Журнал', exact: true }).click();
  await page.getByRole('button', { name: /^Изменить ·/ }).click();
  await page.getByRole('button', { name: 'Удалить', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Удалить рабочий день?' })
    .getByRole('button', { name: 'Удалить', exact: true })
    .click();
  await expect(page.getByText('Смены не найдены')).toBeVisible();
});

test('duration displays use localized quarter hours after aggregating exact minutes', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-09T12:00:00Z'));
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Round work time').selectOption('none');
  await page.getByLabel('Time display').selectOption('decimal');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const add = page.getByRole('button', { name: 'Add work day' });
  await add.click();
  await fillShift(page, '0701', '0723');
  await page.getByRole('button', { name: 'Add break', exact: true }).click();
  const breakCard = page.getByRole('group', { name: 'Break 1' });
  await expect(breakCard.getByText('0.25', { exact: true })).toBeVisible();
  const breakStart = breakCard.getByLabel('Break start (optional)', { exact: true });
  await breakStart.fill('0703');
  await expect(breakStart).toHaveValue('07:03');
  await expect(page.getByText('Calculated work time').locator('..')).toContainText('0.00');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await add.click();
  await fillShift(page, '0801', '0808');
  await page.getByRole('button', { name: 'Remove break 1', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.locator('.overview-panel').getByRole('definition').filter({ hasText: '0.25' }),
  ).toHaveCount(2);
  await expect(page.locator('.week-chart li[title$=" · 0.25"]')).toHaveCount(1);

  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await expect(
    page.locator('.journal-summary').getByRole('definition').filter({ hasText: '0.25' }),
  ).toHaveCount(2);
  await expect(page.locator('.entry-total', { hasText: '0.00' })).toHaveCount(2);
  const firstShift = page.getByRole('button', { name: /^Shift details ·.* · 07:01$/ });
  await expect(firstShift.getByText('0.25 · breaks', { exact: true })).toBeVisible();
  await expect(firstShift.getByText('07:01–07:23', { exact: true })).toBeVisible();
  await firstShift.click();
  const details = page.getByRole('dialog', { name: 'Shift details' });
  await expect(details.getByText('07:01', { exact: true })).toBeVisible();
  await expect(details.getByText('07:23', { exact: true })).toBeVisible();
  await expect(details.getByText('Break 1 · 07:03', { exact: true })).toBeVisible();
  await expect(details.locator('.details-total dd')).toHaveText('0.00');
  await details.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('link', { name: 'Statistics', exact: true }).click();
  await expect(page.locator('.daily-chart strong')).toHaveText('0.25');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Language').selectOption('ru');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.daily-chart strong')).toHaveText('0,25');

  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByLabel('Отображение времени').selectOption('hoursMinutes');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.locator('.daily-chart strong')).toHaveText('0:14');
  await page.reload();
  await page.getByRole('link', { name: 'Журнал', exact: true }).click();
  await expect(page.locator('.entry-total', { hasText: '0:07' })).toHaveCount(2);
});

test('production reload and first visit to journal work offline after caching', async ({
  page,
  context,
}) => {
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Work overview' })).toBeVisible();
  await page.getByRole('button', { name: 'Add work day' }).click();
  await fillShift(page, '22:03', '23:59');
  await page.getByRole('button', { name: 'End time · Next 15-minute boundary' }).click();
  await expect(page.getByLabel('End time', { exact: true })).toHaveValue('00:00');
  await expect(page.getByText('Ends the next day')).toBeVisible();
  await expect(page.getByLabel('End date', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Work day saved.' })).toBeVisible();
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await page.reload();
  await expect(page.getByText('22:03–00:00')).toBeVisible();
});

test('one date handles normal and overnight shifts, equal times and manual overrides', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-09T12:00:00Z'));
  await page.goto('./');
  await useHoursAndMinutes(page);
  await page.getByRole('button', { name: 'Add work day' }).click();
  await page.getByLabel('Date', { exact: true }).fill('2026-12-09');
  await expect(page.getByLabel('End date', { exact: true })).toHaveCount(0);
  await fillShift(page, '0600', '1800');
  const total = page.getByText('Calculated work time').locator('..');
  await expect(total).toContainText('12:00');
  for (let index = 0; index < 3; index += 1) {
    await page.getByRole('button', { name: 'Add break', exact: true }).click();
  }
  await page
    .getByRole('group', { name: 'Break 2' })
    .getByRole('button', { name: 'Add 15 minutes' })
    .click();
  await expect(total).toContainText('11:00');

  await fillShift(page, '2200', '0600');
  await expect(page.getByText('Ends the next day')).toBeVisible();
  await expect(total).toContainText('7:00');
  await fillShift(page, '0600', '0600');
  await expect(page.getByText('Ends the next day')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('The shift must end after it starts.');

  await page.getByRole('button', { name: 'Change end date' }).click();
  await page.getByLabel('End date', { exact: true }).fill('2026-12-10');
  await expect(total).toContainText('23:00');
  await page.getByRole('button', { name: 'Use automatic end date' }).click();
  await expect(total).toContainText('—');
  await fillShift(page, '2200', '0600');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: /^Shift details ·/ }).click();
  await expect(page.getByRole('dialog').getByText(/December 10, 2026 · 06:00/)).toBeVisible();
});

test('weekly chart opens matching statistics and team entry points explain access', async ({
  page,
}) => {
  await page.goto('./');
  const week = page.getByRole('region', { name: 'Work time by period' });
  const startRange = await week.locator('.chart-range').innerText();
  const chart = await week.locator('.week-chart').boundingBox();
  if (!chart) throw new Error('The week chart is not displayed.');
  await page.mouse.click(chart.x + chart.width / 2, chart.y + chart.height / 2);
  await expect(page).toHaveURL(/#\/statistics\?period=week&date=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole('combobox', { name: 'Period', exact: true })).toHaveValue('week');
  await expect(page.getByText(startRange, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Teams', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Teams', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create team' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Join team' })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Teams', exact: true })).toBeVisible();
});

test.describe('shift details on touch screens', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('closes by backdrop tap, Escape or close while keeping taps inside', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Add work day' }).click();
    await fillShift(page, '0701', '1730');
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    const open = page.getByRole('button', { name: /^Shift details ·/ });
    const details = page.getByRole('dialog', { name: 'Shift details' });
    await open.click();
    await details.getByText('Actual work time').tap();
    await expect(details).toBeVisible();

    const bounds = await details.boundingBox();
    if (!bounds) throw new Error('Missing shift details bounds.');
    await page.mouse.move(bounds.x + 12, bounds.y + 12);
    await page.mouse.down();
    await page.mouse.move(2, 2);
    await page.mouse.up();
    await expect(details).toBeVisible();

    await page.touchscreen.tap(2, 2);
    await expect(details).toBeHidden();

    await open.click();
    await expect(details).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(details).toBeHidden();

    await open.click();
    await details.getByRole('button', { name: 'Close' }).tap();
    await expect(details).toBeHidden();
  });
});

test('break cards stand out in both themes and edits survive accidental dismissal', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Add work day' }).click();
  const editor = page.getByRole('dialog', { name: 'Add work day' });
  await fillShift(page, '0701', '1730');
  for (let count = 0; count < 2; count += 1) {
    await editor.getByRole('button', { name: 'Add break', exact: true }).click();
  }
  const cards = editor.getByRole('group', { name: /^Break [12]$/ });
  await expect(cards).toHaveCount(2);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const dialogBackground = await editor.evaluate(
      (node) => getComputedStyle(node).backgroundColor,
    );
    for (const card of await cards.all()) {
      await expect(card).not.toHaveCSS('background-color', dialogBackground);
      await expect(card).toHaveCSS('border-inline-start-width', '3px');
      await expect(card.locator('legend')).toHaveCSS('font-weight', '720');
    }
  }

  await editor.getByRole('textbox', { name: 'Note' }).fill('Unsaved new shift');
  await page.mouse.click(2, 2);
  await expect(editor.getByRole('textbox', { name: 'Note' })).toHaveValue('Unsaved new shift');
  await page.keyboard.press('Escape');
  const confirmation = page.getByRole('dialog', { name: 'Discard unsaved changes?' });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Keep editing' }).click();
  await expect(editor.getByRole('textbox', { name: 'Note' })).toHaveValue('Unsaved new shift');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();

  const edit = page.getByRole('button', { name: /^Edit ·/ });
  await edit.click();
  const editForm = page.getByRole('dialog', { name: 'Edit work day' });
  await editForm.getByRole('textbox', { name: 'Note' }).fill('Unsaved edits');
  await page.mouse.click(2, 2);
  await expect(editForm.getByRole('textbox', { name: 'Note' })).toHaveValue('Unsaved edits');
  await editForm.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(confirmation).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editForm.getByRole('textbox', { name: 'Note' })).toHaveValue('Unsaved edits');
  await editForm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await confirmation.getByRole('button', { name: 'Discard changes' }).click();
  await edit.click();
  await expect(editForm.getByRole('textbox', { name: 'Note' })).toHaveValue('Unsaved new shift');
});

test('production opens a real Phase 1 IndexedDB without changing its saved work time', async ({
  page,
}) => {
  const blankRoute = '**/worktimer-v2/';
  await page.route(blankRoute, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Migration setup</title>',
    }),
  );
  await page.goto('./');
  await page.evaluate(seedPhase1Database, { name: 'worktimer-v2-local', fixtures: phase1Fixtures });
  await page.unroute(blankRoute);
  await page.reload();
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await expect(page.getByText('Existing private note')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Shift details ·/ })).toContainText('7:45');
  await page.getByRole('button', { name: /^Edit ·/ }).click();
  await page.getByRole('textbox', { name: 'Note' }).fill('Note after migration');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Note after migration')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Shift details ·/ })).toContainText('7:45');

  await page.getByRole('button', { name: /^Edit ·/ }).click();
  await page.getByLabel('End time', { exact: true }).fill('1415');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Confirm recalculation');
  await page.getByRole('checkbox', { name: /I agree to recalculate/ }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Shift details ·/ })).toContainText('7:30');
});

test('rotation retains the selected page, period, search and open draft', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('#/journal');
  await page.getByRole('combobox', { name: 'Period', exact: true }).selectOption('week');
  await page.getByRole('searchbox').fill('draft search');
  await page.getByRole('button', { name: 'Add work day' }).click();
  await fillShift(page, '0701', '1730');
  await page.getByRole('textbox', { name: 'Note' }).fill('Draft survives rotation');
  await page.setViewportSize({ width: 800, height: 360 });
  await expect(page.getByRole('dialog', { name: 'Add work day' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('Draft survives rotation');
  await expect(page.getByLabel('Start time', { exact: true })).toHaveValue('07:01');
  await expect(page.getByLabel('End time', { exact: true })).toHaveValue('17:30');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).toHaveURL(/#\/journal$/);
  await expect(page.getByRole('combobox', { name: 'Period', exact: true })).toHaveValue('week');
  await expect(page.getByRole('searchbox')).toHaveValue('draft search');
});

const viewports = [
  [320, 568, 'bottom'],
  [360, 800, 'bottom'],
  [390, 844, 'bottom'],
  [412, 915, 'bottom'],
  [800, 360, 'left'],
  [915, 412, 'left'],
  [768, 1024, 'left'],
  [1280, 800, 'left'],
  [1920, 1080, 'left'],
] as const;

for (const [index, [width, height, position]] of viewports.entries()) {
  test(`navigation and both themes fit ${width} × ${height}`, async ({ browser }) => {
    const russian = index % 2 === 0;
    const page = await browser.newPage({
      locale: russian ? 'ru-RU' : 'en-GB',
      viewport: { width, height },
    });
    const names = russian
      ? {
          home: 'Обзор работы',
          journal: 'Журнал',
          stats: 'Статистика',
          team: 'Команды',
          add: 'Добавить день',
          cancel: 'Отмена',
        }
      : {
          home: 'Work overview',
          journal: 'Journal',
          stats: 'Statistics',
          team: 'Teams',
          add: 'Add work day',
          cancel: 'Cancel',
        };
    try {
      await page.goto('./');
      await expect(page.getByRole('heading', { name: names.home })).toBeVisible();
      const card = page.locator('.overview-panel');
      const navigation = page.getByRole('navigation');
      const box = await navigation.boundingBox();
      const top = await page.locator('.topbar').boundingBox();
      if (!box || !top) throw new Error('Missing navigation layout.');
      expect(
        position === 'bottom' ? box.y + box.height === height : box.x + box.width <= top.x,
      ).toBe(true);
      expect(await navigation.getByRole('link').count()).toBe(4);
      const pageFits = () =>
        page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        const bg = await card.evaluate((element) => getComputedStyle(element).colorScheme);
        expect(bg).toBe(colorScheme);
        expect(await pageFits()).toBe(true);
      }
      await page.getByRole('button', { name: names.add, exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      await page.getByRole('button', { name: names.cancel, exact: true }).click();
      for (const name of [names.journal, names.stats, names.team]) {
        await navigation.getByRole('link', { name, exact: true }).click();
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(await pageFits()).toBe(true);
      }
    } finally {
      await page.close();
    }
  });
}

test('dashboard shifts, totals, chart and journal stay on the selected calendar period', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-23T12:00:00Z'));
  await page.goto('./');
  await useHoursAndMinutes(page);
  for (const [date, note] of [
    ['2026-11-20', 'November only'],
    ['2026-12-15', 'Previous week in December'],
    ['2026-12-23', 'Current week'],
  ]) {
    await page.getByRole('button', { name: 'Add work day' }).click();
    await page.getByLabel('Date', { exact: true }).fill(date);
    await fillShift(page, '0800', '1600');
    await page.getByRole('textbox', { name: 'Note' }).fill(note);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  }

  const recent = page.getByRole('region', { name: 'Shifts in this period' });
  const overview = page.getByRole('region', { name: 'Work time', exact: true });
  const chart = page.getByRole('region', { name: 'Work time by period' });
  const period = page.getByRole('combobox', { name: 'Period', exact: true });
  const next = page.getByRole('button', { name: 'Next period' });
  const previous = page.getByRole('button', { name: 'Previous period' });
  await expect(next).toBeDisabled();
  await expect(recent.getByText('Current week')).toBeVisible();
  await expect(recent.getByText('Previous week in December')).toHaveCount(0);
  await expect(chart.getByRole('listitem')).toHaveCount(7);
  await expect(overview).toContainText('8:00');

  await previous.click();
  await expect(recent.getByText('Previous week in December')).toBeVisible();
  await expect(recent.getByText('Current week')).toHaveCount(0);
  await previous.click();
  await expect(recent.getByText('No shifts in this period')).toBeVisible();

  await period.selectOption('month');
  await expect(recent.getByText('Current week')).toBeVisible();
  await expect(recent.getByText('Previous week in December')).toBeVisible();
  await expect(recent.getByText('November only')).toHaveCount(0);
  await expect(overview).toContainText('16:00');
  await period.selectOption('year');
  await expect(chart.getByRole('listitem')).toHaveCount(12);
  await expect(recent.getByText('November only')).toBeVisible();
  await expect(overview).toContainText('24:00');

  await period.selectOption('month');
  await previous.click();
  await expect(recent.getByText('November only')).toBeVisible();
  await page.getByRole('button', { name: 'Add work day' }).click();
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-12-23');
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await recent.getByRole('link').click();
  await expect(period).toHaveValue('month');
  await expect(page.getByText('November only')).toBeVisible();
  await expect(page.getByText('Current week')).toHaveCount(0);
  await page.goBack();
  await expect(recent.getByText('November only')).toBeVisible();
  await chart.getByRole('link').click();
  await expect(period).toHaveValue('month');
  await expect(page).toHaveURL(/statistics\?period=month&date=2026-11-/);
});

test('time zone Default changes only its draft and dirty dismissal requires confirmation', async ({
  page,
}) => {
  await page.goto('./');
  const open = () => page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const timezone = settings.getByLabel('Time zone', { exact: true });
  const rounding = settings.getByLabel('Round work time');
  const defaults = settings.getByRole('button', { name: 'Use default time zone' });
  const save = settings.getByRole('button', { name: 'Save', exact: true });
  await open();
  await timezone.selectOption('Asia/Bishkek');
  await rounding.selectOption('nearest');
  await save.click();
  await expect(settings).toBeHidden();

  await open();
  await settings.getByRole('button', { name: 'Cancel' }).click();
  await expect(settings).toBeHidden();
  await open();
  await settings.getByLabel('Appearance').selectOption('dark');
  await defaults.click();
  await expect(timezone).toHaveValue('device');
  await expect(defaults).toBeDisabled();
  await expect(rounding).toHaveValue('nearest');
  await expect(settings.getByLabel('Appearance')).toHaveValue('dark');

  const keepEditing = page.waitForEvent('dialog').then(async (confirmation) => {
    await confirmation.dismiss();
    expect(confirmation.message()).toBe('Discard unsaved settings?');
  });
  await page.keyboard.press('Escape');
  await keepEditing;
  await expect(settings).toBeVisible();
  await expect(timezone).toHaveValue('device');

  page.once('dialog', (confirmation) => void confirmation.accept());
  await settings.getByRole('button', { name: 'Close' }).click();
  await expect(settings).toBeHidden();
  await open();
  await expect(timezone).toHaveValue('Asia/Bishkek');
  await expect(settings.getByLabel('Appearance')).not.toHaveValue('dark');
  await defaults.click();
  await save.click();
  await expect(settings).toBeHidden();
  await page.reload();
  await open();
  await expect(timezone).toHaveValue('device');
  await expect(rounding).toHaveValue('nearest');
});

test('Current period returns Journal and Statistics to the present in the selected time zone', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-31T20:00:00Z'));
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByLabel('Time zone', { exact: true }).selectOption('Asia/Bishkek');
  await settings.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(settings).toBeHidden();

  for (const [date, note] of [
    ['2026-12-31', 'Earlier period'],
    ['2027-01-01', 'Current period shift'],
  ]) {
    await page.getByRole('button', { name: 'Add work day' }).click();
    await page.getByLabel('Date', { exact: true }).fill(date);
    await fillShift(page, '0800', '1600');
    await page.getByRole('textbox', { name: 'Note' }).fill(note);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  }

  const picker = page.getByRole('region', { name: 'Period', exact: true });
  const period = picker.getByRole('combobox');
  const current = picker.getByRole('button', { name: 'Current period', exact: true });
  const previous = picker.getByRole('button', { name: 'Previous period' });
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await expect(period).toHaveValue('all');
  await current.click();
  await expect(period).toHaveValue('month');
  await expect(page.getByText('Current period shift', { exact: true })).toBeVisible();
  await expect(page.getByText('Earlier period', { exact: true })).toHaveCount(0);
  await period.selectOption('day');
  await previous.click();
  await expect(page.getByText('Earlier period', { exact: true })).toBeVisible();
  await current.click();
  await expect(period).toHaveValue('day');
  await expect(current).toBeDisabled();
  await expect(page.getByText('Current period shift', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Statistics', exact: true }).click();
  await period.selectOption('custom');
  await picker.getByLabel('From', { exact: true }).fill('2027-02-01');
  await expect(picker.getByRole('alert')).toBeVisible();
  await current.click();
  await expect(period).toHaveValue('month');
  await expect(picker.getByRole('alert')).toHaveCount(0);
  await expect(current).toBeDisabled();
  const days = page.getByRole('region', { name: 'Recorded days' });
  await expect(days.getByRole('listitem')).toHaveCount(1);
  await expect(days.getByRole('listitem')).toContainText('Jan');
});
