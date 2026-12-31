import { expect, test, type Locator, type Page } from '@playwright/test';

async function checkLayout(page: Page, panel: Locator) {
  for (const width of [1280, 768, 375, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(panel).toBeVisible();
    expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
}

test('TC-EX03 动态 AVR 与空载绕组按同一场电流对照，切换工况隔离旧读数', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const input = (name: string) => page.getByRole('spinbutton', { name, exact: true });
  const diagram = page.locator('.excitation-diagram');
  const reading = (name: string) => diagram.locator(`[data-reading="${name}"]`);
  const metric = (label: string) => page.getByText(label, { exact: true }).locator('..').locator('.metric-value');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/sync');
  await button('动态').click();
  await diagram.locator('summary').press('Enter');
  const supply = diagram.getByRole('figure', { name: '无刷励磁供电路径' });
  await expect(supply.locator('div b')).toHaveText([
    '交流励磁机定子 · 固定', '励磁机转子', '旋转整流器', '主发电机转子', '主发电机定子 · 固定',
  ]);
  await expect(supply).toContainText('共用主轴 · 250.000 rpm');
  await page.getByRole('combobox', { name: '励磁模式' }).selectOption('auto');
  await expect(reading('error')).toHaveText('0.000000 pu');
  await expect(reading('command')).toHaveText('100.000 A');
  const reference = input('AVR 参考电压');
  await reference.fill('1.2');
  await reference.press('Enter');
  await expect(reading('command')).toHaveText('200.000 A');
  await button('单步').click();
  await expect(diagram).toHaveAttribute('data-tick', '1');
  await expect(reading('current')).toHaveText('100.995 A');
  await expect(reading('terminal')).toHaveText(await metric('机端线电压').innerText() + ' V');
  await button('磁场').click();
  const field = page.locator('.section-view');
  await expect(field).toHaveAttribute('data-tick', '1');
  await expect(field).toContainText('场电流 100.995 A · 每极磁通 0.174052 Wb');
  await expect(reading('flux')).toHaveText('0.174052 Wb');
  // The loaded rotor slows slightly during the first step. The open-circuit run holds 250 rpm.
  await expect(reading('emf')).toHaveText('1.009850 pu');
  await expect(reading('terminal')).toHaveText('5049.2 V');
  await checkLayout(page, diagram);

  // Each lab starts a separate run. Match the measured current, not the saturated command.
  const current = (await reading('current').innerText()).split(' ')[0];
  await button('空载').click();
  await expect(diagram).toHaveCount(0);
  await expect(input('手动励磁电流')).toBeEnabled();
  await expect(input('手动励磁电流')).toHaveValue('100');
  await button('定子绕组展开').press('Enter');
  const winding = page.locator('.winding-diagram');
  await expect(winding).toHaveAttribute('data-tick', '0');
  await input('手动励磁电流').fill(current);
  await input('手动励磁电流').press('Enter');
  await expect(metric('每极磁通')).toHaveText('0.174052');
  const emf = 1 + 0.5 * (1 - Math.exp(-2 * (Number(current) / 100 - 1)));
  await expect(metric('线电压有效值')).toHaveText((6300 * emf).toFixed(3));
  await button('单步').click();
  await expect(winding).toHaveAttribute('data-tick', '1');
  await expect(winding).toContainText('10.50° 机械角 · 126.00° 电角');
  const voltages = [0, -120, 120].map(offset =>
    6300 * Math.sqrt(2 / 3) * emf * Math.cos((36 + offset) * Math.PI / 180));
  await expect(winding.locator('.winding-voltages b')).toHaveText(voltages.map((value, i) =>
    `${'ABC'[i]} 相${value.toFixed(1)} V`));
  await checkLayout(page, winding);
  await button('动态').click();
  await expect(winding).toHaveCount(0);
  await expect(diagram).toHaveAttribute('data-tick', '0');
  await diagram.locator('summary').click();
  await expect(reading('current')).toHaveText('100.000 A');
  await expect(reading('measured')).toHaveCount(0);
  expect(errors).toEqual([]);
});
