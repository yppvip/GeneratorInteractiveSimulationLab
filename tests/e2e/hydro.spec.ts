import { expect, test, type Page } from '@playwright/test';

function metric(page: Page, name: string) {
  return page.getByText(name, { exact: true }).locator('..').locator('.metric-value');
}

async function commit(page: Page, name: string, value: string) {
  const field = page.getByRole('spinbutton', { name, exact: true });
  await field.fill(value);
  await field.press('Enter');
  await expect(field).toHaveValue(value);
}

test('TC-M01/M02 水力台默认工况、零水头、全关导叶、效率和转速', async ({ page }) => {
  await page.goto('/#/hydro');
  const particles = page.locator('.water-particles circle');
  const flow = metric(page, '流量');
  const power = metric(page, '水力功率');
  const torque = metric(page, '驱动转矩');
  await expect(flow).toHaveText('17.500');
  await expect(power).toHaveText('7.725375');
  await expect(metric(page, '可用轴功率')).toHaveText('6.9528375');
  await expect(metric(page, '功率损失')).toHaveText('0.7725375');
  await expect(torque).toHaveText('265578.83');
  await expect(particles).toHaveCount(20);
  await commit(page, '净水头', '0');
  await expect(flow).toHaveText('0.000');
  await expect(power).toHaveText('0.000000');
  await expect(torque).toHaveText('0.00');
  await expect(particles).toHaveCount(0);
  await commit(page, '净水头', '45');
  const slider = page.getByRole('slider', { name: '调节导叶开度' });
  await slider.press('Home');
  await expect(flow).toHaveText('0.000');
  await expect(metric(page, '有效水头')).toHaveText('45.000');
  await expect(particles).toHaveCount(0);
  await slider.press('End');
  await expect(flow).toHaveText('25.000');
  await expect(particles).toHaveCount(20);
  await commit(page, '导叶目标', '0.7');
  await commit(page, '给定转速', '125');
  await expect(torque).toHaveText('531157.66');
  await commit(page, '水轮效率', '0.5');
  await expect(metric(page, '可用轴功率')).toHaveText('3.8626875');
  await expect(metric(page, '功率损失')).toHaveText('3.8626875');
  await expect(page.getByRole('spinbutton', { name: '给定转速' })).toHaveValue('125');
});

test('TC-UI02 暂停和单步时角度、流量粒子及仪表来自同一 tick', async ({ page }) => {
  await page.goto('/#/hydro');
  const toolbar = page.getByRole('group', { name: '仿真工具栏' });
  const scene = page.locator('.turbine-scene');
  const readings = page.getByRole('region', { name: '读数', exact: true });
  const pointer = scene.locator('.shaft-rotation');
  const particle = scene.locator('.water-particles circle').first();
  await expect(scene).toHaveAttribute('data-tick', '0');
  const initial = await particle.getAttribute('cx');
  await toolbar.getByRole('button', { name: '单步' }).click();
  await expect(scene).toHaveAttribute('data-tick', '1');
  await expect(readings).toHaveAttribute('data-tick', '1');
  expect(Number(await particle.getAttribute('cx'))).toBeCloseTo(Number(initial) + 17.5 * 0.002 * 3, 9);
  expect(Number((await pointer.getAttribute('transform'))!.slice(7, -1))).toBeCloseTo(10.5, 9);
  await toolbar.getByRole('button', { name: '播放' }).click();
  await expect(scene).not.toHaveAttribute('data-tick', '1');
  await toolbar.getByRole('button', { name: '暂停' }).click();
  await expect(toolbar.getByRole('status')).toHaveText('已暂停');
  const tick = await scene.getAttribute('data-tick');
  const rotation = await pointer.getAttribute('transform');
  await expect(readings).toHaveAttribute('data-tick', tick!);
  await expect(toolbar.locator('.toolbar-time')).toHaveText(`t = ${(Number(tick) * 0.002).toFixed(3)} s`);
  await expect(pointer).toHaveAttribute('transform', rotation!);
  await toolbar.getByRole('button', { name: '复位' }).click();
  await expect(scene).toHaveAttribute('data-tick', '0');
  await expect(particle).toHaveAttribute('cx', initial!);
});

test('TC-M05 独立转子响应、切换场景与复位隔离', async ({ page }) => {
  await page.goto('/#/hydro');
  await commit(page, '净水头', '60');
  await page.getByRole('button', { name: '独立转子' }).click();
  await expect(metric(page, '转子速度')).toHaveText('1.000000');
  await commit(page, '反向扭矩', '0.12');
  const step = page.getByRole('button', { name: '单步' });
  await step.click();
  await expect(page.locator('.turbine-scene')).toHaveAttribute('data-tick', '1');
  await expect(metric(page, '转子速度')).toHaveText('1.000000');
  await commit(page, '反向扭矩', '0');
  await step.click();
  await expect(metric(page, '转子速度')).toHaveText('1.000040');
  await expect(metric(page, '动能')).toHaveText('30.002400');
  await page.getByRole('button', { name: '水力计算' }).click();
  await expect(metric(page, '有效水头')).toHaveText('45.000');
  await expect(page.locator('.turbine-scene')).toHaveAttribute('data-tick', '0');
});

test('减弱动画时停止粒子和转动显示，读数仍随单步更新', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/hydro');
  await expect(page.locator('.water-particles').first()).toBeHidden();
  await page.getByRole('button', { name: '独立转子' }).click();
  await expect(metric(page, '转子速度')).toHaveText('1.000000');
  await page.getByRole('button', { name: '单步' }).click();
  await expect(metric(page, '转子速度')).toHaveText('1.000040');
  await expect(page.locator('.shaft-rotation')).toHaveCSS('transform', 'none');
});
