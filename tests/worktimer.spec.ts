import { expect, test, type Page } from '@playwright/test';

async function fillShift(page: Page, start: string, end: string) {
  await page.getByLabel('Start time', { exact: true }).fill(start);
  await page.getByLabel('End time', { exact: true }).fill(end);
}

test('manual minutes, dynamic breaks, notes, journal, edits, deletion and localization', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Add work day' }).click();
  const start = page.getByLabel('Start time', { exact: true });
  await start.fill('');
  await expect(start).toHaveValue('');
  await start.fill('07:01');
  await page.getByRole('button', { name: 'Start time · Next 15-minute boundary' }).click();
  await expect(start).toHaveValue('07:15');
  await page.getByRole('button', { name: 'Start time · Previous 15-minute boundary' }).click();
  await expect(start).toHaveValue('07:00');
  await fillShift(page, '07:01', '16:38');
  for (let index = 0; index < 4; index += 1) {
    await page.getByRole('button', { name: 'Add break', exact: true }).click();
  }
  await page.getByRole('group', { name: 'Break 1' }).getByLabel('Label (optional)').fill('Coffee');
  await page.getByRole('group', { name: 'Break 1' }).getByLabel('Paid break').check();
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
  await expect(page.getByText('Calculated work time').locator('..')).toContainText('9:15');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Work day saved.' })).toBeVisible();
  await page.reload();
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
  await page.getByRole('button', { name: /^Edit ·/ }).click();
  await page.getByRole('textbox', { name: 'Note' }).fill('Updated note');
  await fillShift(page, '08:01', '16:38');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Updated note')).toBeVisible();
  await page.getByRole('button', { name: 'Add work day' }).click();
  await expect(page.getByLabel('Start time', { exact: true })).toHaveValue('07:01');
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('');
  await expect(page.getByRole('group', { name: 'Break 3' }).getByText('0 min')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('link', { name: 'Statistics' }).click();
  await expect(page.getByRole('heading', { name: 'Period totals' })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: '8:15' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Language').selectOption('ru');
  await page.getByLabel('Time display').selectOption('decimal');
  await page.getByLabel('Appearance').selectOption('dark');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Статистика', exact: true })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: '8,25' })).toHaveCount(2);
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
  expect(await page.getByLabel('End date').inputValue()).not.toBe(
    await page.getByLabel('Work date').inputValue(),
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Work day saved.' })).toBeVisible();
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await page.reload();
  await expect(page.getByText('22:03–00:00')).toBeVisible();
});

test('Russian device language and a 320-pixel viewport fit all main screens', async ({
  browser,
}) => {
  const page = await browser.newPage({ locale: 'ru-RU', viewport: { width: 320, height: 720 } });
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Обзор работы' })).toBeVisible();
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= 320);
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Добавить рабочий день' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(
    await page.getByRole('dialog').evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth),
  ).toBe(true);
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  await page.getByRole('link', { name: 'Журнал', exact: true }).click();
  await page.getByRole('combobox', { name: 'Период', exact: true }).selectOption('custom');
  await expect(page.getByLabel('С', { exact: true })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('link', { name: 'Статистика', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Статистика', exact: true })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.close();
});
