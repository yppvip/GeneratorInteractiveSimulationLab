import { expect, test, type Page } from '@playwright/test';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function openTrend(page: Page, mode = '动态') {
  await page.goto('/#/sync');
  await button(page, mode).click();
  await button(page, '实时趋势与因果').click();
  const panel = page.getByRole('region', { name: '实时趋势', exact: true });
  await expect(panel.locator('canvas')).toBeVisible();
  return panel;
}

test('同 tick 的负荷阶跃与甩负荷按命令顺序保留瞬时峰值和前后读数', async ({ page }) => {
  const panel = await openTrend(page);
  await button(page, '负荷阶跃').click();
  await expect(page.getByText('负载电阻 1.20 pu')).toBeVisible();
  await button(page, '甩负荷').click();
  await expect(page.getByText('负载已断开')).toBeVisible();
  const events = panel.getByRole('combobox', { name: '事件游标' });
  await expect(events.locator('option')).toHaveCount(3);
  await expect(panel).toHaveAttribute('data-samples', '1');
  await panel.getByRole('combobox', { name: '趋势量' }).selectOption('electromagneticPower');
  await events.selectOption({ index: 1 });
  await expect(panel.getByText('0.000000 s · tick 0')).toBeVisible();
  await expect(panel.getByText('事件前 轴电磁功率 3.985828 MW')).toBeVisible();
  await expect(panel.getByText('事件后 轴电磁功率 4.166098 MW')).toBeVisible();
  await expect(panel.getByRole('combobox', { name: '参数', exact: true })).toHaveValue('loadResistance');
  await events.selectOption({ index: 2 });
  await expect(panel.getByText('事件前 轴电磁功率 4.166098 MW')).toBeVisible();
  await expect(panel.getByText('事件后 轴电磁功率 0.000000 MW')).toBeVisible();
  await expect(panel.getByRole('combobox', { name: '参数', exact: true })).toHaveValue('loadBranch');
  await button(page, '复位').click();
  await expect(events.locator('option')).toHaveCount(1);
  await expect(panel).toHaveAttribute('data-samples', '1');
  await expect(panel.getByText(/事件前/)).toHaveCount(0);
});

test('TC-UI02 倍速播放、暂停、单步、游标定位及切工况隔离', async ({ page }) => {
  const panel = await openTrend(page);
  await page.getByRole('combobox', { name: '播放倍率' }).selectOption('2');
  await button(page, '播放').click();
  await expect.poll(async () => Number(await panel.getAttribute('data-samples'))).toBeGreaterThanOrEqual(4);
  await button(page, '暂停').click();
  await expect(page.locator('.toolbar-status')).toHaveText('已暂停');
  const tick = Number(await panel.getAttribute('data-tick'));
  await expect(panel).toHaveAttribute('data-samples', String(Math.floor(tick / 50) + 1));
  await panel.getByRole('slider', { name: '采样游标' }).press('Home');
  await expect(panel.getByText('0.000000 s · tick 0')).toBeVisible();
  await button(page, '单步').click();
  await expect(panel).toHaveAttribute('data-tick', String(tick + 1));
  await expect(panel.getByText('0.000000 s · tick 0')).toBeVisible();
  await button(page, '回到实时').click();
  await expect(panel.getByText(new RegExp('tick ' + (tick + 1) + '$'))).toBeVisible();
  await expect(page.getByRole('region', { name: '动态响应' })).toHaveAttribute('data-tick', String(tick + 1));
  await page.getByRole('combobox', { name: '动态工况' }).selectOption('pid');
  await expect(button(page, '实时趋势与因果')).toBeEnabled();
  await button(page, '实时趋势与因果').click();
  await expect(panel).toHaveAttribute('data-tick', '0');
  await expect(panel).toHaveAttribute('data-samples', '1');
  await expect(panel.getByRole('combobox', { name: '事件游标' }).locator('option')).toHaveCount(1);
});

test('调速和励磁参数选择高亮对应路径，缩放与窄屏保留读数', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const panel = await openTrend(page);
  await page.getByRole('combobox', { name: '调速模式' }).selectOption('pid');
  await page.getByRole('combobox', { name: '励磁模式' }).selectOption('auto');
  const parameter = panel.getByRole('combobox', { name: '参数', exact: true });
  const metric = panel.getByRole('combobox', { name: '趋势量' });
  await parameter.selectOption('speedReference');
  await expect(panel.locator('.causal-direct')).toContainText('导叶伺服');
  await expect(panel.locator('.causal-indirect')).toContainText('流量');
  await expect(metric).toHaveValue('gateOpening');
  await parameter.selectOption('voltageReference');
  await expect(panel.locator('.causal-direct')).toContainText('场电流指令');
  await expect(panel.locator('.causal-indirect')).toContainText('磁通');
  await expect(metric).toHaveValue('fieldCurrent');
  await panel.getByRole('combobox', { name: '时间窗口' }).selectOption('5');
  await expect(panel.getByText('场电流 100.000000 A')).toBeVisible();
  for (const width of [1280, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(panel.locator('canvas')).toBeVisible();
  }
});

test('失步诊断使用 RK4 步内时刻并保留最后有效帧', async ({ page }) => {
  const panel = await openTrend(page);
  await page.getByRole('combobox', { name: '动态工况' }).selectOption('grid');
  await button(page, '实时趋势与因果').click();
  await button(page, '过载 +1.5 pu').click();
  await button(page, '播放').click();
  await expect(page.getByText('功角达到失步阈值。')).toBeVisible();
  const events = panel.getByRole('combobox', { name: '事件游标' });
  await expect(events.locator('option').filter({ hasText: '诊断' })).toHaveCount(1);
  await events.selectOption({ index: await events.locator('option').count() - 1 });
  await expect(panel.getByText('功角达到失步阈值。')).toBeVisible();
  await expect(panel.getByText('0.170336 s · tick 85')).toBeVisible();
  await expect(panel).toHaveAttribute('data-tick', '85');
  await expect(page.getByRole('region', { name: '最后有效读数' })).toHaveAttribute('data-tick', '85');
});

test('限速解除使用步内时间，事件前后开度连续', async ({ page }) => {
  const panel = await openTrend(page);
  const gate = page.getByRole('spinbutton', { name: '导叶目标' });
  await gate.fill('0.6');
  await gate.press('Enter');
  await panel.getByRole('combobox', { name: '参数', exact: true }).selectOption('gateCommand');
  await button(page, '播放').click();
  const events = panel.getByRole('combobox', { name: '事件游标' });
  const limit = events.locator('option').filter({ hasText: '开启限速' });
  await expect(limit).toHaveCount(1);
  await button(page, '暂停').click();
  await events.selectOption(await limit.getAttribute('value') as string);
  const time = Number((await panel.locator('.trend-readout span').first().innerText()).split(' ')[0]);
  const expected = (0.6 - 0.401286484340146 - 0.25 * 0.3) / 0.25;
  expect(Math.abs(time - expected)).toBeLessThan(0.000011);
  const before = await panel.getByText(/事件前 导叶实际开度/).innerText();
  const after = await panel.getByText(/事件后 导叶实际开度/).innerText();
  expect(before.replace('事件前', '事件后')).toBe(after);
});

test('水力台从历史追踪净水头与导叶变化，独立转子重新初始化', async ({ page }) => {
  await page.goto('/#/hydro');
  await button(page, '实时趋势与因果').click();
  const panel = page.getByRole('region', { name: '实时趋势', exact: true });
  await panel.getByRole('combobox', { name: '参数', exact: true }).selectOption('netHead');
  await expect(panel.locator('.causal-direct')).toContainText('水力功率');
  const head = page.getByRole('spinbutton', { name: '净水头' });
  await head.fill('0');
  await head.press('Enter');
  await panel.getByRole('combobox', { name: '事件游标' }).selectOption({ index: 1 });
  await expect(panel.getByText('事件前 水力功率 7.725375 MW')).toBeVisible();
  await expect(panel.getByText('事件后 水力功率 0.000000 MW')).toBeVisible();
  await button(page, '独立转子').click();
  await expect(panel.getByRole('combobox', { name: '趋势量' })).toHaveValue('rotorSpeedPu');
  await expect(panel.getByRole('combobox', { name: '事件游标' }).locator('option')).toHaveCount(1);
  await expect(panel.locator('.causal-direct')).toContainText('净转矩');
});

test('同期拒绝记录原因，开路相差折返不跨段插值', async ({ page }) => {
  const panel = await openTrend(page, '并网');
  const field = page.getByRole('spinbutton', { name: '手动励磁电流' });
  await field.fill('80');
  await field.press('Enter');
  await button(page, '合闸').click();
  const events = panel.getByRole('combobox', { name: '事件游标' });
  await expect(events.locator('option')).toHaveCount(3);
  await events.selectOption({ index: 2 });
  await expect(panel.getByText('电压差超限。')).toBeVisible();
  await panel.getByRole('combobox', { name: '参数', exact: true }).selectOption('breakerCommand');
  await expect(panel.locator('.causal-direct')).toContainText('同期判据');
  await button(page, '回到实时').click();
  await panel.getByRole('combobox', { name: '趋势量' }).selectOption('syncPhaseError');
  const speed = page.getByRole('spinbutton', { name: '给定转速' });
  await speed.fill('275');
  await speed.press('Enter');
  await button(page, '播放').click();
  await expect.poll(async () => Number(await panel.getAttribute('data-samples'))).toBeGreaterThanOrEqual(3);
  await button(page, '暂停').click();
  await expect(page.locator('.toolbar-status')).toHaveText('已暂停');
  await expect(panel.getByRole('slider')).toBeEnabled();
});
