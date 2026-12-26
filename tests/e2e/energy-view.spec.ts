import { expect, test, type Page } from '@playwright/test';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function flow(page: Page, name: string) {
  return page.locator(`[data-flow="${name}"]`);
}

async function openDynamic(page: Page, preset = 'manual') {
  await page.goto('/#/sync');
  await button(page, '动态').click();
  await page.getByRole('combobox', { name: '动态工况' }).selectOption(preset);
  await expect(button(page, '单步')).toBeEnabled();
  await expect(page.locator('.section-view')).toHaveAttribute('data-tick', '0');
}

async function checkLedger(page: Page) {
  const values = await page.locator('.energy-flow li').evaluateAll(rows => Object.fromEntries(
    rows.map(row => [row.getAttribute('data-flow'), Number(row.getAttribute('data-value'))]),
  ));
  expect(values.hydraulic).toBeCloseTo(values.shaft + values['water-loss'], 10);
  expect(values.shaft + (values.extra ?? 0)).toBeCloseTo(values.electromagnetic + values.kinetic + values.damping, 10);
  expect(values.electromagnetic).toBeCloseTo(values.active + values.copper, 10);
  return values;
}

test('M01/M02 水力默认账本，零水头和关导叶时所有能流停止', async ({ page }) => {
  await page.goto('/#/hydro');
  const energy = page.locator('.energy-flow');
  await expect(flow(page, 'hydraulic')).toContainText('+7.725375 MW');
  await expect(flow(page, 'shaft')).toContainText('+6.9528375 MW');
  await expect(flow(page, 'water-loss')).toContainText('+0.7725375 MW');
  await expect(energy.locator('.energy-pulse')).toHaveCount(3);
  const head = page.getByRole('spinbutton', { name: '净水头', exact: true });
  await head.fill('0');
  await head.press('Enter');
  await expect(energy.locator('[data-direction="0"]')).toHaveCount(3);
  await expect(energy.locator('.energy-pulse')).toHaveCount(0);
  await head.fill('45');
  await head.press('Enter');
  await expect(energy.locator('.energy-pulse')).toHaveCount(3);
  await page.getByRole('slider', { name: '调节导叶开度' }).press('Home');
  await expect(energy.locator('[data-direction="0"]')).toHaveCount(3);
  await expect(energy.locator('.energy-pulse')).toHaveCount(0);
});

test('孤网功率守恒，负荷阶跃释放动能，甩负荷后电气路径归零', async ({ page }) => {
  await openDynamic(page);
  const initial = await checkLedger(page);
  expect(initial.shaft).toBeCloseTo(3.9858281665, 9);
  expect(initial.active).toBeCloseTo(3.9366204114, 9);
  expect(initial.copper).toBeCloseTo(0.0492077551, 9);
  await expect(flow(page, 'kinetic')).toHaveAttribute('data-direction', '0');
  await button(page, '负荷阶跃').click();
  await expect(flow(page, 'kinetic')).toHaveAttribute('data-direction', '-1');
  await expect(flow(page, 'kinetic').locator('g')).toHaveAttribute('transform', 'rotate(180 36 8)');
  expect((await checkLedger(page)).kinetic).toBeCloseTo(-0.1802693611, 9);
  await button(page, '甩负荷').click();
  await expect(flow(page, 'kinetic')).toHaveAttribute('data-direction', '1');
  await expect(flow(page, 'kinetic').locator('g')).not.toHaveAttribute('transform');
  for (const id of ['active', 'reactive', 'electromagnetic', 'copper']) {
    await expect(flow(page, id)).toHaveAttribute('data-direction', '0');
    await expect(flow(page, id).locator('.energy-pulse')).toHaveCount(0);
  }
  const released = await checkLedger(page);
  expect(released.kinetic).toBeCloseTo(released.shaft, 10);
});

test('并网附加转矩独立入账，负无功沿虚线反向交换', async ({ page }) => {
  await openDynamic(page, 'grid');
  await expect(flow(page, 'reactive')).toHaveAttribute('data-direction', '-1');
  await expect(flow(page, 'reactive').locator('g')).toHaveAttribute('transform', 'rotate(180 36 8)');
  await expect(flow(page, 'reactive').locator('path').first()).toHaveAttribute('stroke-dasharray', '4 4');
  await button(page, '转矩阶跃 +0.05 pu').click();
  await expect(flow(page, 'extra')).toContainText('+0.500000 MW');
  const grid = await checkLedger(page);
  expect(grid['water-loss']).toBeCloseTo(0.44145, 10);
  expect(grid.kinetic).toBeCloseTo(0.5, 10);
  await button(page, '单步').click();
  await expect(page.locator('.energy-flow')).toHaveAttribute('data-tick', '1');
  const next = await checkLedger(page);
  expect(next.damping).toBeGreaterThan(0);
  expect(next.extra).toBeGreaterThan(0.5);
});

test('M06 空载磁通控制气隙磁力线，零励磁消隐，定子和转子分层', async ({ page }) => {
  await page.goto('/#/sync');
  const scene = page.locator('.magnetic-scene');
  await expect(scene.locator('.field-lines path')).toHaveCount(12);
  await expect(scene.locator('.magnetic-rotor .winding-phase')).toHaveCount(0);
  const current = page.getByRole('spinbutton', { name: '手动励磁电流' });
  await current.fill('50');
  await current.press('Enter');
  await expect(scene.locator('.field-lines')).toHaveAttribute('opacity', '0.5');
  await current.fill('0');
  await current.press('Enter');
  await expect(scene.locator('.field-lines')).toHaveCount(0);
  await expect(scene.locator('.magnetic-pole text')).toHaveCount(0);
});

test('TC-UI02 剖面聚焦、单步、倍速、暂停、复位与仪表同步', async ({ page }) => {
  await openDynamic(page);
  const section = page.locator('.section-view');
  const energy = page.locator('.energy-flow');
  const rotor = section.locator('.magnetic-rotor');
  const water = section.locator('.section-water');
  const pulse = flow(page, 'shaft').locator('.energy-pulse');
  await expect(section.locator('.magnetic-pole')).toHaveCount(24);
  await expect(section.locator('.section-reading')).toContainText('开度 40.13%');
  for (const [name, text] of [['转轮', '有效水头'], ['主轴', '动能'], ['磁场', '每极磁通']]) {
    await button(page, name).press('Enter');
    await expect(section.locator('.section-reading')).toContainText(text);
  }
  const initial = await rotor.getAttribute('transform');
  const phase = await section.locator('.winding-phase').first().getAttribute('opacity');
  await button(page, '单步').click();
  await expect(section).toHaveAttribute('data-tick', '1');
  await expect(energy).toHaveAttribute('data-tick', '1');
  await expect(rotor).not.toHaveAttribute('transform', initial!);
  await expect(section.locator('.winding-phase').first()).not.toHaveAttribute('opacity', phase!);
  expect(Number(await pulse.getAttribute('stroke-dashoffset'))).toBeCloseTo(-0.072, 10);
  await page.getByRole('combobox', { name: '播放倍率' }).selectOption('2');
  await button(page, '播放').click();
  await expect(section).not.toHaveAttribute('data-tick', '1');
  await button(page, '暂停').click();
  await expect(page.locator('.simulation-toolbar').getByRole('status')).toHaveText('已暂停');
  const tick = await section.getAttribute('data-tick');
  await expect(energy).toHaveAttribute('data-tick', tick!);
  await expect(page.locator('.control-response')).toHaveAttribute('data-tick', tick!);
  const stopped = await rotor.getAttribute('transform');
  const offset = await water.getAttribute('stroke-dashoffset');
  await expect(pulse).toHaveAttribute('stroke-dashoffset', String(-Number(tick) * 0.002 * 36));
  await page.waitForTimeout(150);
  await expect(rotor).toHaveAttribute('transform', stopped!);
  await expect(water).toHaveAttribute('stroke-dashoffset', offset!);
  await button(page, '复位').click();
  await expect(section).toHaveAttribute('data-tick', '0');
  await expect(energy).toHaveAttribute('data-tick', '0');
  await expect(rotor).toHaveAttribute('transform', initial!);
  await expect(pulse).toHaveAttribute('stroke-dashoffset', '0');
});

test('TC-UI02 减弱动画保留静态箭头与读数，窄屏无裁切', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDynamic(page);
  await button(page, '负荷阶跃').click();
  await button(page, '单步').click();
  await expect(page.locator('.section-view .magnetic-rotor')).toHaveCSS('transform', 'none');
  await expect(page.locator('.section-water')).toBeHidden();
  await expect(page.locator('.runner-static')).toBeVisible();
  await expect(flow(page, 'kinetic').locator('.energy-pulse')).toBeHidden();
  await expect(flow(page, 'kinetic')).toHaveAttribute('data-direction', '-1');
  await expect(flow(page, 'active')).toContainText('MW');
  for (const width of [1280, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(await page.locator('.energy-flow li').evaluateAll(rows =>
      rows.every(row => row.scrollWidth <= row.clientWidth))).toBe(true);
  }
});
