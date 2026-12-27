import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const metric = (page: Page, name: string) => page.getByText(name, { exact: true }).locator('..').locator('.metric-value');
const speed = (page: Page) => page.getByRole('spinbutton', { name: '异步机转速给定' });

async function openLab(page: Page) {
  await page.goto('/#/induction');
  await expect(button(page, '单步')).toBeEnabled();
  await expect(page.locator('.slip-scene')).toHaveAttribute('data-tick', '0');
}

async function setSpeed(page: Page, value: string) {
  await speed(page).fill(value);
  await speed(page).press('Enter');
  await expect(speed(page)).toHaveValue(value);
}

async function angles(page: Page) {
  return page.locator('.slip-field, .slip-rotor').evaluateAll(groups =>
    groups.map(group => (group as SVGGElement).transform.baseVal.getItem(0).angle));
}

test('TC-M13 三个转速下的滑差、转子电流和机端功率', async ({ page }) => {
  await openLab(page);
  await expect(metric(page, '同步转速')).toHaveText('1500.000');
  await expect(speed(page)).toHaveValue('1530');
  await expect(page.locator('.slip-field text')).toHaveCount(4);
  const cases = [
    ['1530', '-0.020000', '0.766868', '7.203451', '-4.682692', '1', '转子超前 · 顺时针'],
    ['1500', '0.000000', '0.000000', '-0.020545', '-3.204997', '0', '同步 · 相对静止'],
    ['1470', '0.020000', '0.745267', '-7.082224', '-4.422605', '-1', '转子滞后 · 逆时针'],
  ];
  for (const [rpm, slip, current, p, q, direction, motion] of cases) {
    await button(page, rpm + ' rpm').click();
    await expect(metric(page, '滑差')).toHaveText(slip);
    await expect(metric(page, '转子频率')).toHaveText(direction === '0' ? '0.00000' : '1.00000');
    await expect(metric(page, '折算转子电流')).toHaveText(current);
    await expect(metric(page, '机端有功')).toHaveText(p);
    await expect(metric(page, '机端无功')).toHaveText(q);
    await expect(page.locator('.slip-scene')).toHaveAttribute('data-direction', direction);
    await expect(page.locator('.slip-motion')).toHaveText(motion);
    await expect(page.locator('.rotor-current')).toHaveCount(direction === '0' ? 0 : 18);
    await expect(page.locator('.slip-direction')).toHaveCount(direction === '0' ? 0 : 1);
    await expect(page.getByRole('table', { name: '功率读数' })).toContainText('吸收无功');
    if (direction === '0') {
      await expect(metric(page, '磁化电流')).toHaveText('0.320506');
      await expect(metric(page, '磁化无功需求')).toHaveText('0.308173');
      await expect(metric(page, '气隙功率')).toHaveText('0.000000');
      await expect(metric(page, '定子铜损')).toHaveText('0.002054');
      await expect(metric(page, '转子铜损')).toHaveText('0.000000');
    }
  }
});

test('TC-M13 近同步净有功过零，转速输入和滑块边界', async ({ page }) => {
  await openLab(page);
  for (const [rpm, p, direction] of [['1500.015', '-0.016847', '吸收有功'], ['1500.15', '0.016435', '送出有功']]) {
    await setSpeed(page, rpm);
    await expect(metric(page, '机端有功')).toHaveText(p);
    await expect(page.getByRole('region', { name: '滑差与功率' })).toContainText(direction);
    await expect(page.locator('.slip-scene')).toHaveAttribute('data-direction', '1');
  }
  await speed(page).fill('1651');
  await speed(page).press('Enter');
  await expect(speed(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('允许范围为 1350～1650 rpm。')).toBeVisible();
  await speed(page).press('Escape');
  await expect(speed(page)).toHaveValue('1500.15');
  const slider = page.getByRole('slider', { name: '调节异步机转速' });
  await slider.press('Home');
  await expect(metric(page, '滑差')).toHaveText('0.100000');
  await slider.press('End');
  await expect(metric(page, '滑差')).toHaveText('-0.100000');
  await expect(speed(page)).toHaveValue('1650');
});

test('TC-UI02 双相位慢放、变速连续、相对转向与同帧读数', async ({ page }) => {
  await openLab(page);
  let previous = await angles(page);
  for (const [index, rpm] of [1530, 1500, 1470].entries()) {
    await button(page, rpm + ' rpm').press('Enter');
    await expect(speed(page)).toHaveValue(String(rpm));
    expect(await angles(page)).toEqual(previous);
    await button(page, '单步').click();
    const tick = String(index + 1);
    for (const selector of ['.slip-scene', '.lab-readings', '.induction-balance', '.load-charts', '.phase-waveform']) {
      await expect(page.locator(selector).first()).toHaveAttribute('data-tick', tick);
    }
    const next = await angles(page);
    const fieldStep = next[0] - previous[0];
    const rotorStep = next[1] - previous[1];
    expect(fieldStep).toBeCloseTo(0.72, 5);
    expect(rotorStep).toBeCloseTo(0.72 * rpm / 1500, 5);
    previous = next;
  }
  await expect(page.locator('.slip-direction')).toHaveAttribute('transform', 'scale(-1 1)');
  await expect(page.getByRole('table', { name: '相量读数' })).toContainText('1.0000 pu');
  const voltage = page.getByRole('figure', { name: '三相电压波形' });
  await expect(voltage.getByRole('img')).toHaveAttribute('aria-label', /20.000 ms/);
  await expect(voltage.getByRole('table')).toContainText('A 相 -1589.56 V');
  await voltage.getByRole('button', { name: '冻结波形' }).click();
  await button(page, '单步').click();
  await expect(voltage).toHaveAttribute('data-tick', '3');
  await expect(page.locator('.slip-scene')).toHaveAttribute('data-tick', '4');
  await button(page, '复位').click();
  await expect(voltage).toHaveAttribute('data-tick', '0');
  await expect(speed(page)).toHaveValue('1530');
  expect(await angles(page)).toEqual([0, 0]);
});

test('TC-UI02 倍速、暂停、滑差事件游标及切换工况', async ({ page }) => {
  await openLab(page);
  await button(page, '实时趋势与因果').click();
  await expect(page.getByRole('combobox', { name: '趋势量' })).toHaveValue('slip');
  await button(page, '1470 rpm').click();
  const events = page.getByRole('combobox', { name: '事件游标' });
  await events.selectOption({ index: 1 });
  await expect(page.locator('.trend-readout')).toContainText('事件前 滑差 -0.020000');
  await expect(page.locator('.trend-readout')).toContainText('事件后 滑差 0.020000');
  await page.getByRole('combobox', { name: '播放倍率' }).selectOption('2');
  await button(page, '播放').click();
  await expect(page.locator('.slip-scene')).not.toHaveAttribute('data-tick', '0');
  await button(page, '暂停').click();
  await expect(page.locator('.toolbar-status')).toHaveText('已暂停');
  const tick = await page.locator('.slip-scene').getAttribute('data-tick');
  await expect(page.locator('.trend-panel')).toHaveAttribute('data-tick', tick!);
  const stopped = await angles(page);
  await page.waitForTimeout(150);
  expect(await angles(page)).toEqual(stopped);
  await page.getByRole('link', { name: '同步发电机' }).click();
  await page.getByRole('link', { name: '异步发电机' }).click();
  await expect(speed(page)).toHaveValue('1530');
  await expect(page.locator('.slip-scene')).toHaveAttribute('data-tick', '0');
});

test('TC-UI02 减弱动画、窄屏与实验恢复', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openLab(page);
  await button(page, '1470 rpm').click();
  await button(page, '单步').click();
  await expect(page.locator('.slip-field')).toHaveCSS('transform', 'none');
  await expect(page.locator('.slip-rotor')).toHaveCSS('transform', 'none');
  await expect(page.locator('.slip-motion')).toHaveText('转子滞后 · 逆时针');
  const saved = await angles(page);
  await page.getByText('实验引导与记录', { exact: true }).click();
  await button(page, '保存实验').click();
  await expect(page.getByText('已保存至本地浏览器。')).toBeVisible();
  await button(page, '1500 rpm').click();
  await expect(page.locator('.rotor-current')).toHaveCount(0);
  await button(page, '恢复').click();
  await expect(page.getByText(/已恢复至 tick 1/)).toBeVisible();
  expect(await angles(page)).toEqual(saved);
  await expect(metric(page, '滑差')).toHaveText('0.020000');
  for (const width of [1280, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole('figure', { name: '三相电流波形' })).toBeVisible();
  }
});
