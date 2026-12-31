import { expect, test, type Page } from '@playwright/test';
import { trips } from '../fixtures/dynamics/benchmarks';

function metric(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator('..').locator('.metric-value');
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function openLab(page: Page, preset = 'manual') {
  await page.goto('/#/sync');
  await button(page, '动态').click();
  await page.getByRole('combobox', { name: '动态工况' }).selectOption(preset);
  await expect(button(page, '单步')).toBeEnabled();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.000 s');
}

async function edit(page: Page, name: string, value: string) {
  const input = page.getByRole('spinbutton', { name, exact: true });
  await input.fill(value);
  await input.press('Enter');
}

test('TC-EX01 无刷励磁结构与手动给定、AVR 反馈、限幅及复位同帧', async ({ page }) => {
  await openLab(page);
  const diagram = page.locator('.excitation-diagram');
  const reading = (name: string) => diagram.locator(`[data-reading="${name}"]`);
  await diagram.locator('summary').click();
  await expect(diagram.getByRole('figure', { name: '无刷励磁供电路径' })).toBeVisible();
  await expect(diagram).toHaveAttribute('data-tick', '0');
  await expect(reading('measured')).toHaveCount(0);
  await expect(reading('flux')).toHaveText('0.172354 Wb');
  await expect(reading('emf')).toHaveText('1.000000 pu');
  await expect(reading('terminal')).toHaveText('4999.9 V');
  await edit(page, '手动励磁电流', '120');
  await expect(reading('command')).toHaveText('120.000 A');
  await expect(reading('current')).toHaveText('100.000 A');
  await button(page, '单步').click();
  await expect(diagram).toHaveAttribute('data-tick', '1');
  await expect(reading('current')).toHaveText('100.199 A');
  await expect(reading('flux')).toHaveText('0.172696 Wb');
  await expect(reading('emf')).toHaveText('1.001986 pu');
  await expect(reading('terminal')).toHaveText(await metric(page, '机端线电压').innerText() + ' V');

  await page.getByRole('combobox', { name: '励磁模式' }).selectOption('auto');
  await expect(reading('measured')).toBeVisible();
  await expect(reading('reference')).toHaveText('0.793637 pu');
  await expect(reading('measured')).toHaveText('0.793652 pu');
  await expect(reading('error')).toHaveText('-0.000016 pu');
  await expect(reading('command')).toHaveText('100.199 A');
  await edit(page, 'AVR 参考电压', '1.2');
  await expect(reading('reference')).toHaveText('1.200000 pu');
  await expect(reading('error')).toHaveText('0.406348 pu');
  await expect(reading('command')).toHaveText('200.000 A');
  await expect(diagram).toContainText('主转子电流指令 · 上限');
  await button(page, '单步').click();
  await expect(diagram).toHaveAttribute('data-tick', '2');
  await expect(reading('current')).toHaveText(await metric(page, '场电流').innerText() + ' A');
  await expect(reading('measured')).toHaveText(/0\.\d{6} pu/);
  expect(Number((await reading('measured').innerText()).split(' ')[0])).toBeGreaterThan(0.793652);
  await button(page, '复位').click();
  await expect(diagram).toHaveAttribute('data-tick', '0');
  await expect(reading('measured')).toHaveCount(0);
  await expect(reading('command')).toHaveText('100.000 A');
  await expect(reading('current')).toHaveText('100.000 A');
  await expect(reading('flux')).toHaveText('0.172354 Wb');
});

test('TC-M11/M12 模式切换、无扰接入、限幅提示及复位', async ({ page }) => {
  await openLab(page);
  const governor = page.getByRole('combobox', { name: '调速模式' });
  const avr = page.getByRole('combobox', { name: '励磁模式' });
  await expect(governor).toHaveValue('manual');
  await expect(avr).toHaveValue('manual');
  await expect(metric(page, '导叶开度')).toHaveText('0.401286');
  await expect(metric(page, '场电流')).toHaveText('100.000');
  await edit(page, '导叶目标', '0');
  await expect(page.getByRole('spinbutton', { name: '导叶目标' })).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');
  await governor.selectOption('droop');
  await expect(page.getByRole('spinbutton', { name: '调速参考' })).toBeEnabled();
  await avr.selectOption('auto');
  await expect(page.getByRole('spinbutton', { name: 'AVR 参考电压' })).toBeEnabled();
  await expect(metric(page, '导叶开度')).toHaveText('0.401286');
  await expect(metric(page, '场电流')).toHaveText('100.000');
  await edit(page, '调速参考', '1.05');
  await expect(page.getByText('导叶开度上限')).toBeVisible();
  await edit(page, 'AVR 参考电压', '1.2');
  await expect(page.getByText('励磁上限 200 A')).toBeVisible();
  await button(page, '单步').click();
  await expect(metric(page, '导叶开度')).toHaveText('0.401786');
  await expect(metric(page, '场电流')).toHaveText('100.995');
  await button(page, '复位').click();
  await expect(governor).toHaveValue('manual');
  await expect(avr).toHaveValue('manual');
  await expect(metric(page, '场电流')).toHaveText('100.000');
  await expect(page.locator('.control-limit')).toHaveCount(0);
});

test('TC-D01 PID 与 AVR 对负荷阶跃响应，暂停后单步保持同一 tick', async ({ page }) => {
  await openLab(page, 'pid');
  await expect(page.getByRole('combobox', { name: '调速模式' })).toHaveValue('pid');
  await expect(page.getByRole('combobox', { name: '励磁模式' })).toHaveValue('auto');
  await button(page, '负荷阶跃').click();
  await expect(page.getByText('负载电阻 1.20 pu')).toBeVisible();
  await expect(page.getByText('已在 tick 0 生效')).toBeVisible();
  await expect(metric(page, '电磁功率')).toHaveText('4.166');
  await page.getByRole('combobox', { name: '播放倍率' }).selectOption('2');
  await button(page, '播放').click();
  await expect.poll(async () => Number(await metric(page, '场电流').innerText())).toBeGreaterThan(101);
  await button(page, '暂停').click();
  await expect(page.locator('.toolbar-status')).toHaveText('已暂停');
  const response = page.getByRole('region', { name: '动态响应' });
  const tick = Number(await response.getAttribute('data-tick'));
  expect(Number(await metric(page, '基波频率').innerText())).toBeLessThan(50);
  expect(Number(await metric(page, '导叶开度').innerText())).toBeGreaterThan(0.401286);
  await button(page, '单步').click();
  for (const name of ['控制器', '动态响应', '水力与电气量']) {
    await expect(page.getByRole('region', { name })).toHaveAttribute('data-tick', String(tick + 1));
  }
  await page.getByRole('combobox', { name: '动态工况' }).selectOption('droop');
  await expect(page.getByRole('combobox', { name: '调速模式' })).toHaveValue('droop');
  await expect(metric(page, '基波频率')).toHaveText('50.000');
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.000 s');
  await expect(page.getByText('负载电阻 1.60 pu')).toBeVisible();
});

test('控制指令拒绝时保持原模式，切回手动跟踪实际开度和电流', async ({ page }) => {
  await openLab(page, 'pid');
  const governor = page.getByRole('combobox', { name: '调速模式' });
  const avr = page.getByRole('combobox', { name: '励磁模式' });
  await edit(page, 'AVR 参考电压', '1.2');
  await expect(page.getByText('励磁上限 200 A')).toBeVisible();
  await button(page, '单步').click();
  await expect(metric(page, '场电流')).toHaveText('100.995');
  await avr.selectOption('manual');
  await expect(page.getByRole('spinbutton', { name: '手动励磁电流' })).toBeEnabled();
  await expect(page.getByText('励磁上限 200 A')).toHaveCount(0);
  await avr.selectOption('auto');
  await expect(page.getByText(/无扰接入所需的励磁偏置/)).toBeVisible();
  await expect(avr).toHaveValue('manual');
  await governor.selectOption('manual');
  await expect(page.getByRole('spinbutton', { name: '导叶目标' })).toBeEnabled();
  await expect(metric(page, '导叶开度')).toHaveText('0.401286');
  await expect(metric(page, '场电流')).toHaveText('100.995');
});

test('TC-D02 无阻尼甩负荷后超速，保留最后有效帧并允许复位', async ({ page }) => {
  await openLab(page, 'release');
  await button(page, '甩负荷').click();
  await expect(page.getByText('负载已断开')).toBeVisible();
  await expect(page.getByText('已在 tick 0 生效')).toBeVisible();
  await expect(metric(page, '机端有功')).toHaveText('0.000');
  await expect(button(page, '负荷阶跃')).toBeDisabled();
  await page.getByRole('combobox', { name: '播放倍率' }).selectOption('2');
  await button(page, '播放').click();
  await expect(page.getByText('转子超速，超过 1.30 pu。')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.toolbar-status')).toHaveText('故障');
  // The reference disturbance occurs at 1 s. This run sheds the load at tick zero.
  const lastTick = String(Math.floor((trips.overspeedSeconds - 1) / 0.002));
  await expect(page.getByRole('region', { name: '最后有效读数' })).toHaveAttribute('data-tick', lastTick);
  await expect(page.getByRole('region', { name: '水力与电气量' })).toHaveAttribute('data-tick', lastTick);
  await expect(page.locator('.excitation-diagram')).toHaveAttribute('data-tick', lastTick);
  await expect(metric(page, '基波频率')).toHaveText('64.996');
  await expect(button(page, '单步')).toBeDisabled();
  await expect(button(page, '复位')).toBeEnabled();
  await button(page, '复位').click();
  await expect(metric(page, '基波频率')).toHaveText('50.000');
  await expect(button(page, '甩负荷')).toBeEnabled();
  await expect(page.locator('.control-error').filter({ hasText: '超速' })).toHaveCount(0);
});

test('TC-D02 并网转矩阶跃、过载失步及切换工况清除诊断', async ({ page }) => {
  await openLab(page, 'grid');
  await expect(page.getByRole('combobox', { name: '调速模式' }).getByRole('option', { name: 'PID' })).toHaveCount(0);
  await expect(metric(page, '功角')).toHaveText('0.540339');
  await button(page, '转矩阶跃 +0.05 pu').click();
  await expect(page.getByText('附加转矩 0.05 pu')).toBeVisible();
  await button(page, '单步').click();
  await expect(metric(page, '功角')).not.toHaveText('0.540339');
  await button(page, '过载 +1.5 pu').click();
  await expect(page.getByText('附加转矩 1.50 pu')).toBeVisible();
  await button(page, '播放').click();
  await expect(page.getByText('功角达到失步阈值。')).toBeVisible();
  await expect(page.getByRole('region', { name: '最后有效读数' })).toBeVisible();
  expect(Number(await metric(page, '功角').innerText())).toBeLessThan(Math.PI / 2);
  await page.getByRole('combobox', { name: '动态工况' }).selectOption('oscillating');
  await expect(page.getByText(/长水柱调差在负荷阶跃后会持续振荡/)).toBeVisible();
  await expect(page.getByText('功角达到失步阈值。')).toHaveCount(0);
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.000 s');
});

test('TC-UI02 减弱动画、窄屏与键盘控制，切回空载后重新进入动态工况', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openLab(page);
  const diagram = page.locator('.excitation-diagram');
  await diagram.locator('summary').press('Enter');
  await expect(diagram.getByRole('figure')).toBeVisible();
  for (const width of [1280, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole('meter', { name: '实际导叶开度' })).toBeVisible();
    await expect(page.getByRole('meter', { name: '实际场电流' })).toBeVisible();
    expect(await diagram.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await button(page, '单步').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
  await button(page, '空载').click();
  await expect(page.getByRole('region', { name: '同步机空载实验' })).toBeVisible();
  await button(page, '动态').click();
  await expect(metric(page, '导叶开度')).toHaveText('0.401286');
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.000 s');
});
