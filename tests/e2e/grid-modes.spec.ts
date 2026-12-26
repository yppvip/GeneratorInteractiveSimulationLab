import { expect, test, type Page } from '@playwright/test';

function metric(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator('..').locator('.metric-value');
}

async function mode(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('button', { name: '单步' })).toBeEnabled();
}

test('TC-M09 孤网平衡、负载阶跃及工况切换恢复初值', async ({ page }) => {
  await page.goto('/#/sync');
  await mode(page, '孤网');
  await expect(metric(page, '导叶开度')).toHaveText('0.401286');
  await expect(metric(page, '轴功率')).toHaveText('3.985828');
  await expect(metric(page, '电磁功率')).toHaveText('3.985828');
  await page.getByRole('combobox', { name: '孤网负载' }).selectOption('open');
  await expect(metric(page, '机端有功')).toHaveText('0.000000');
  await page.getByRole('button', { name: '单步' }).click();
  await expect(metric(page, '基波频率')).not.toHaveText('50.000');
  await mode(page, '并网');
  await expect(page.getByText('断路器已断开')).toBeVisible();
  await mode(page, '孤网');
  await expect(metric(page, '基波频率')).toHaveText('50.000');
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.000 s');
});

test('TC-M14 合闸拒绝、重新同期、机端与母线功率及分闸', async ({ page }) => {
  await page.goto('/#/sync');
  await mode(page, '并网');
  const field = page.getByRole('spinbutton', { name: '手动励磁电流' });
  const close = page.getByRole('button', { name: '合闸' });
  await field.fill('80');
  await field.press('Enter');
  await expect(metric(page, '相对电压差')).toHaveText('-20.000');
  await close.click();
  await expect(page.getByText('电压差超限。')).toBeVisible();
  await expect(metric(page, '母线有功')).toHaveText('0.000000');
  await field.fill('100');
  await field.press('Enter');
  await expect(metric(page, '相对电压差')).toHaveText('0.000');
  await close.click();
  await expect(page.getByText('断路器已闭合')).toBeVisible();
  await expect(metric(page, '机端有功')).not.toHaveText('0.000000');
  await expect(metric(page, '母线有功')).toHaveText(await metric(page, '机端有功').innerText());
  expect(Number(await metric(page, '机端无功').innerText())).toBeGreaterThan(Number(await metric(page, '母线无功').innerText()));
  await page.getByRole('button', { name: '分闸' }).click();
  await expect(metric(page, '母线有功')).toHaveText('0.000000');
  await expect(metric(page, '机端无功')).toHaveText('0.000000');
  await page.getByRole('combobox', { name: '源侧相序' }).selectOption('ACB');
  await expect(page.getByText(/相序不符/)).toBeVisible();
  await close.click();
  await expect(page.getByText('两侧相序不匹配。')).toBeVisible();
  await expect(metric(page, '母线有功')).toHaveText('0.000000');
});

test('TC-UI02 倍速、暂停、单步、复位及窄屏同期表', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/sync');
  await mode(page, '并网');
  const scope = page.getByRole('region', { name: '同期表' });
  await expect(scope.locator('.sync-angle')).toHaveText('5.00°');
  await page.getByRole('combobox', { name: '播放倍率' }).selectOption('2');
  await page.getByRole('button', { name: '播放' }).click();
  await expect(scope).not.toHaveAttribute('data-tick', '0');
  await page.getByRole('button', { name: '暂停' }).click();
  await expect(page.locator('.toolbar-status')).toHaveText('已暂停');
  const tick = Number(await scope.getAttribute('data-tick'));
  await page.getByRole('button', { name: '单步' }).click();
  await expect(scope).toHaveAttribute('data-tick', String(tick + 1));
  await expect(page.getByRole('region', { name: '断路器已断开' })).toHaveAttribute('data-tick', String(tick + 1));
  await page.getByRole('button', { name: '复位' }).click();
  await expect(scope).toHaveAttribute('data-tick', '0');
  await expect(scope.locator('.sync-angle')).toHaveText('5.00°');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('TC-D02 并网过载触发失步，保留同一帧并允许复位', async ({ page }) => {
  await page.goto('/#/sync');
  await mode(page, '并网');
  await page.getByRole('button', { name: '合闸' }).click();
  const torque = page.getByRole('spinbutton', { name: '轴输入' });
  await expect(torque).toBeEnabled();
  await torque.fill('1.5');
  await torque.press('Enter');
  await expect(page.getByText('命令已在 tick 0 生效')).toBeVisible();
  await page.getByRole('button', { name: '播放' }).click();
  await expect(page.getByText('功角达到失步阈值。')).toBeVisible();
  await expect(page.locator('.toolbar-status')).toHaveText('故障');
  await expect(page.getByRole('button', { name: '单步' })).toBeDisabled();
  const scope = page.getByRole('region', { name: '同期表' });
  const tick = await scope.getAttribute('data-tick');
  expect(Number(tick)).toBeGreaterThan(0);
  await expect(page.getByRole('region', { name: '断路器已闭合' })).toHaveAttribute('data-tick', tick!);
  await page.getByRole('button', { name: '复位' }).click();
  await expect(scope).toHaveAttribute('data-tick', '0');
  await expect(page.getByText('断路器已断开')).toBeVisible();
  await expect(page.getByText('功角达到失步阈值。')).toHaveCount(0);
});
