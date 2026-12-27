import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function save(page: Page) {
  await page.getByText('实验引导与记录', { exact: true }).click();
  await button(page, '保存实验').click();
  await expect(page.getByText('已保存至本地浏览器。')).toBeVisible();
}

async function download(page: Page, format: string) {
  const pending = page.waitForEvent('download');
  await page.getByRole('region', { name: '记录 A' }).getByRole('button', { name: '导出 ' + format }).click();
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(new RegExp('\\.' + format.toLowerCase() + '$'));
  return readFile(await file.path(), 'utf8');
}

test('TC-UI03 两次水力实验对齐、时间窗及 CSV 导出', async ({ page }) => {
  await page.goto('/#/hydro');
  await button(page, '单步').click();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
  await save(page);
  await page.getByRole('slider', { name: '调节导叶开度' }).press('Home');
  await expect(page.getByText('无流量')).toBeVisible();
  await button(page, '保存实验').click();
  await expect(page.locator('.experiment-index li')).toHaveCount(2);
  await page.getByRole('link', { name: '实验记录' }).click();
  const a = page.getByRole('combobox', { name: '记录 A' });
  const b = page.getByRole('combobox', { name: '记录 B' });
  await expect(a.locator('option')).toHaveCount(3);
  await a.selectOption({ index: 1 });
  await b.selectOption({ index: 2 });
  await page.getByRole('combobox', { name: '比较量' }).selectOption('flow');
  const table = page.getByRole('table', { name: '对齐读数' });
  await expect(table).toContainText('差值 (m³/s)');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody tr').last()).toContainText('17.500000');
  await page.getByRole('spinbutton', { name: '开始时间 (s)' }).fill('0.002');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await page.getByText('窗口内事件（1）').click();
  await expect(page.getByText(/0.002000 s · A · tick 1 · seq/)).toBeVisible();
  const csv = await download(page, 'CSV');
  expect(csv).toContain('flow [m³/s]');
  expect(csv).toContain('""gateCommand"":0');
  expect(csv).toContain('"applied",1,0.002');
  for (const width of [1280, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test('TC-UI03 动态记录导出、导入重放、拒绝损坏和未知版本，恢复原工况', async ({ page }) => {
  await page.goto('/#/sync');
  await button(page, '动态').click();
  await button(page, '负荷阶跃').click();
  await expect(page.getByText('负载电阻 1.20 pu')).toBeVisible();
  await button(page, '单步').click();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
  await button(page, '甩负荷').click();
  await expect(page.getByText('负载已断开')).toBeVisible();
  await save(page);
  await page.getByRole('link', { name: '实验记录' }).click();
  const a = page.getByRole('combobox', { name: '记录 A' });
  await expect(a.locator('option')).toHaveCount(2);
  await a.selectOption({ index: 1 });
  const record = JSON.parse(await download(page, 'JSON'));
  expect(record.events.map((event: { outcome: { appliedTick: number } }) => event.outcome.appliedTick)).toEqual([0, 1]);
  const send = (value: unknown) => page.locator('input[type=file]').setInputFiles({
    name: 'record.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)),
  });
  await send({ ...record, schemaVersion: 999 });
  await expect(page.getByText(/版本或工况不兼容/)).toBeVisible();
  await send({ ...record, final: { ...record.final, data: { ...record.final.data, activePower: 100 } } });
  await expect(page.getByText(/恢复失败/)).toBeVisible();
  await expect(a.locator('option')).toHaveCount(2);
  await send(record);
  await expect(page.getByText(/重放核验通过，已导入至 tick 1/)).toBeVisible();
  await expect(a.locator('option')).toHaveCount(3);
  await expect(page.getByRole('table', { name: '对齐读数' }).locator('tbody tr')).toHaveCount(2);
  await expect(page.getByRole('combobox', { name: '记录 B' })).not.toHaveValue(record.id);
  await page.goto('/#/sync');
  await button(page, '动态').click();
  await page.getByText('实验引导与记录', { exact: true }).click();
  await expect(button(page, '恢复')).toHaveCount(2);
  await button(page, '恢复').first().click();
  await expect(page.getByText('负载已断开')).toBeVisible();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
});
