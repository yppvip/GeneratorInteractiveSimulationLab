import { expect, test, type Page } from '@playwright/test';

function readout(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator('..').locator('.metric-value');
}

async function setValue(page: Page, name: string, value: string) {
  const input = page.getByRole('spinbutton', { name, exact: true });
  await input.fill(value);
  await input.press('Enter');
  await expect(input).toHaveValue(value);
}

test('TC-M06 空载基准、零励磁和饱和段', async ({ page }) => {
  await page.goto('/#/sync');
  const scene = page.locator('.magnetic-scene');
  await expect(scene.locator('.magnetic-pole')).toHaveCount(24);
  await expect(readout(page, '基波频率')).toHaveText('50.000');
  await expect(readout(page, '相电压有效值')).toHaveText('3637.307');
  await expect(readout(page, '线电压有效值')).toHaveText('6300.000');
  await expect(scene.getByText('5143.9 V')).toBeVisible();
  await setValue(page, '手动励磁电流', '0');
  await expect(scene.getByText('无励磁')).toBeVisible();
  await expect(scene.getByText('0.0 V')).toHaveCount(3);
  await expect(scene.locator('.emf-wave')).toHaveCount(3);
  const ordinates = await scene.locator('.emf-wave').evaluateAll(lines =>
    lines.flatMap(line => line.getAttribute('points')!.split(' ').map(point => point.split(',')[1])));
  expect(new Set(ordinates)).toEqual(new Set(['435']));
  await expect(readout(page, '每极磁通')).toHaveText('0.000000');
  await expect(readout(page, '线电压有效值')).toHaveText('0.000');
  await setValue(page, '手动励磁电流', '200');
  await expect(readout(page, '每极磁通')).toHaveText('0.246868');
  await expect(readout(page, '线电压有效值')).toHaveText((6300 * 1.4323323583816936).toFixed(3));
  await setValue(page, '给定转速', '0');
  await expect(readout(page, '基波频率')).toHaveText('0.000');
  await expect(scene.getByText('0.0 V')).toHaveCount(3);
});

test('极对数变更重建额定转速和初始相位，高极数使用局部视图', async ({ page }) => {
  await page.goto('/#/sync');
  const scene = page.locator('.magnetic-scene');
  await page.getByRole('button', { name: '单步' }).click();
  await expect(scene).toHaveAttribute('data-tick', '1');
  await setValue(page, '机组极对数', '4');
  await expect(scene.locator('.magnetic-pole')).toHaveCount(8);
  await expect(scene).toHaveAttribute('data-tick', '0');
  await expect(page.getByRole('spinbutton', { name: '给定转速' })).toHaveValue('750');
  await expect(readout(page, '参考相位')).toHaveText('0.000000');
  await setValue(page, '机组极对数', '40');
  await expect(scene.getByText('80 极 · 40 对极')).toBeVisible();
  await expect(scene.getByText('局部磁极示意')).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: '给定转速' })).toHaveValue('75');
  await expect(readout(page, '基波频率')).toHaveText('50.000');
});

test('TC-UI02 单步跨越相位折返点，绝对机械角连续，暂停读数与画面同步', async ({ page }) => {
  await page.goto('/#/sync');
  const toolbar = page.getByRole('group', { name: '仿真工具栏' });
  const scene = page.locator('.magnetic-scene');
  const readings = page.getByRole('region', { name: '空载读数' });
  const step = toolbar.getByRole('button', { name: '单步' });
  for (let i = 1; i <= 6; i++) {
    await step.click();
    await expect(scene).toHaveAttribute('data-tick', String(i));
  }
  await expect(readings).toHaveAttribute('data-tick', '6');
  await expect(readout(page, '参考相位')).toHaveText('-2.513274');
  await expect(readout(page, '机械角')).toHaveText('0.445059');
  await toolbar.getByRole('button', { name: '播放' }).click();
  await expect(scene).not.toHaveAttribute('data-tick', '6');
  await toolbar.getByRole('button', { name: '暂停' }).click();
  await expect(toolbar.getByRole('status')).toHaveText('已暂停');
  const tick = await scene.getAttribute('data-tick');
  await expect(readings).toHaveAttribute('data-tick', tick!);
  await expect(readout(page, '机械角')).toHaveText((Math.PI / 24 + Number(tick) * Math.PI / 60).toFixed(6));
  await toolbar.getByRole('button', { name: '复位' }).click();
  await expect(scene).toHaveAttribute('data-tick', '0');
  await expect(readout(page, '参考相位')).toHaveText('0.000000');
});

test('减弱动画和窄屏下仍可读取三相电压', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/sync');
  await page.getByRole('button', { name: '单步' }).click();
  await expect(page.locator('.magnetic-rotor')).toHaveCSS('transform', 'none');
  await expect(readout(page, '参考相位')).toHaveText('0.628319');
  for (const width of [1280, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByText('A 相')).toBeVisible();
  }
});
