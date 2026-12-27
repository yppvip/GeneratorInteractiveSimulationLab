import { expect, test, type Page } from '@playwright/test';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function metric(page: Page, name: string) {
  return page.getByText(name, { exact: true }).locator('..').locator('.metric-value');
}

async function showCharts(page: Page, mode: string) {
  await page.goto('/#/sync');
  await button(page, mode).click();
  await button(page, '磁化与 P–Q 能力').click();
  const panel = page.locator('.capability-charts');
  await expect(panel.locator('canvas')).toHaveCount(2);
  return panel;
}

async function checkTerminal(page: Page) {
  const point = page.getByRole('img', { name: '机端运行点与三条参考限制' });
  for (const [label, attr] of [['机端有功', 'data-x'], ['机端无功', 'data-y']]) {
    const reading = await metric(page, label).innerText();
    const precision = reading.split('.')[1].length;
    expect(Number(await point.getAttribute(attr)).toFixed(precision)).toBe(reading);
  }
}

test('M06 曲线取样与实际励磁独立，零点、膝点及上限可回读', async ({ page }) => {
  const panel = await showCharts(page, '空载');
  const field = page.getByRole('spinbutton', { name: '手动励磁电流' });
  const sample = panel.getByRole('slider', { name: '磁化曲线取样' });
  await expect(panel).toContainText('膝点 100 A · 0.172354 Wb');
  await sample.press('End');
  await expect(panel).toContainText('样本 200 A · 0.246868 Wb');
  await expect(field).toHaveValue('100');
  for (const current of ['0', '200']) {
    await field.fill(current);
    await field.press('Enter');
    const point = panel.getByRole('img', { name: '磁化曲线与实际励磁点' });
    await expect(point).toHaveAttribute('data-x', current);
    expect(Number(await point.getAttribute('data-y'))).toBeCloseTo(Number(await metric(page, '每极磁通').innerText()), 6);
  }
  await expect(panel).toContainText('实时 0.000000 MW · 0.000000 Mvar');
  await button(page, '收起磁化与 P–Q 能力').click();
  await expect(panel).toHaveCount(0);
});

test('恒速带载切换支路时参考电压固定，机端 P、Q 跟随测量值', async ({ page }) => {
  const panel = await showCharts(page, '恒速带载');
  const load = page.getByRole('combobox', { name: '负载类型' });
  for (const branch of ['RL', 'RC', 'open']) {
    await load.selectOption(branch);
    await expect(metric(page, '机端无功')).toHaveText(branch === 'open' ? '0.000000' : branch === 'RC' ? /^-/ : /^\d/);
    await checkTerminal(page);
    await expect(panel).toContainText('固定 Vt = 1 pu');
  }
  await expect(panel).toContainText('机端 6300.0 V');
  await button(page, '孤网').click();
  await button(page, '磁化与 P–Q 能力').click();
  await expect(panel).toContainText('实时 3.936620 MW');
  await checkTerminal(page);
});

test('并网点采用机端无功，分闸返回原点', async ({ page }) => {
  const panel = await showCharts(page, '并网');
  await button(page, '合闸').click();
  await expect(metric(page, '机端有功')).not.toHaveText('0.000000');
  await checkTerminal(page);
  expect(await metric(page, '机端无功').innerText()).not.toEqual(await metric(page, '母线无功').innerText());
  await button(page, '分闸').click();
  await expect(panel).toContainText('实时 0.000000 MW · 0.000000 Mvar');
});

test('TC-UI02 动态实际场电流、单步与复位同步，减弱动画和窄屏可读', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const panel = await showCharts(page, '动态');
  const field = page.getByRole('spinbutton', { name: '手动励磁电流' });
  await field.fill('200');
  await field.press('Enter');
  await expect(field).toHaveValue('200');
  await expect(panel).toContainText('实时 100.000 A');
  await button(page, '单步').click();
  await expect(panel.locator('[data-tick="1"]')).toHaveCount(2);
  await expect(panel).toContainText('实时 100.995 A');
  await checkTerminal(page);
  const plot = panel.getByRole('img', { name: '机端运行点与三条参考限制' });
  await plot.hover();
  await expect(panel.getByText(/^光标/)).toBeVisible();
  for (const width of [1280, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(panel.locator('canvas')).toHaveCount(2);
  }
  await button(page, '复位').click();
  await expect(button(page, '磁化与 P–Q 能力')).toBeEnabled();
  await button(page, '磁化与 P–Q 能力').click();
  await expect(panel.locator('[data-tick="0"]')).toHaveCount(2);
  await expect(panel).toContainText('实时 100.000 A');
  await checkTerminal(page);
});
