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

test('TC-EX02 定子相带、磁极位置与三相电压在 24 极和 12 极下同帧联动', async ({ page }) => {
  await page.goto('/#/sync');
  const diagram = page.locator('.winding-diagram');
  const toolbar = page.getByRole('group', { name: '仿真工具栏' });
  const step = toolbar.getByRole('button', { name: '单步' });
  const angle = diagram.locator('.winding-angle');
  const cursor = diagram.locator('.winding-cursor');
  await expect(step).toBeEnabled();
  await page.getByRole('button', { name: '定子绕组展开' }).click();
  await expect(diagram.locator('.phase-belt text:first-of-type')).toHaveText(['A+', 'C−', 'B+', 'A−', 'C+', 'B−']);
  await expect(diagram.locator('.phase-belt text:last-of-type')).toHaveText(['0°', '60°', '120°', '180°', '240°', '300°']);
  const belts = await diagram.locator('.phase-belt').evaluateAll(nodes => nodes.map(node => node.getAttribute('transform')));
  for (const [pairs, pitch, width, spacing, start, next] of [
    [12, 30, 5, 10, 7.5, 10.5],
    [6, 60, 10, 20, 15, 21],
  ]) {
    if (pairs === 6) await setValue(page, '机组极对数', '6');
    await expect(diagram).toHaveAttribute('data-tick', '0');
    await expect(diagram).toContainText(`${pairs * 2} 极 · 一对磁极跨 ${pitch}.00°`);
    await expect(diagram).toContainText(`相带宽 ${width}.00° · 三相磁轴间隔 ${spacing}.00°`);
    await expect(angle).toContainText(`${start.toFixed(2)}° 机械角 · 90.00° 电角`);
    await expect(diagram.locator('.winding-voltages b')).toHaveText(['A 相5143.9 V', 'B 相-2572.0 V', 'C 相-2572.0 V']);
    await expect(cursor).toHaveAttribute('transform', 'translate(140 0)');
    await step.click();
    await expect(diagram).toHaveAttribute('data-tick', '1');
    await expect(angle).toContainText(`${next.toFixed(2)}° 机械角 · 126.00° 电角`);
    await expect(cursor).toHaveAttribute('transform', 'translate(182 0)');
    await expect(diagram.locator('svg[aria-label="转子磁极"] g').first()).toHaveAttribute('transform', 'translate(182 0)');
    const dots = await cursor.locator('circle').evaluateAll(nodes => nodes.map(node => Number(node.getAttribute('cy'))));
    for (const [i, shift] of [0, -120, 120].entries()) {
      expect(dots[i]).toBeCloseTo(195 - 58 * Math.cos((36 + shift) * Math.PI / 180), 7);
    }
    await toolbar.getByRole('button', { name: '播放' }).click();
    await expect(diagram).not.toHaveAttribute('data-tick', '1');
    await toolbar.getByRole('button', { name: '暂停' }).click();
    await expect(toolbar.getByRole('status')).toHaveText('已暂停');
    const tick = Number(await diagram.getAttribute('data-tick'));
    const paused = await cursor.getAttribute('transform');
    await expect(page.getByRole('region', { name: '空载读数' })).toHaveAttribute('data-tick', String(tick));
    await expect(angle).toContainText(`${(90 + tick * 36) % 360}.00° 电角`);
    await step.click();
    await expect(diagram).toHaveAttribute('data-tick', String(tick + 1));
    await expect(cursor).not.toHaveAttribute('transform', paused!);
    expect(await diagram.locator('.phase-belt').evaluateAll(nodes => nodes.map(node => node.getAttribute('transform')))).toEqual(belts);
    await toolbar.getByRole('button', { name: '复位' }).click();
    await expect(diagram).toHaveAttribute('data-tick', '0');
    await expect(cursor).toHaveAttribute('transform', 'translate(140 0)');
    await expect(angle).toContainText(`${start.toFixed(2)}° 机械角 · 90.00° 电角`);
  }
  await page.getByRole('button', { name: '磁极横截面' }).click();
  await expect(page.locator('.magnetic-scene .magnetic-pole')).toHaveCount(12);
});

test('TC-EX02 固定角度波形与相带对齐，零励磁和零速时三相归零', async ({ page }) => {
  await page.goto('/#/sync');
  await page.getByRole('button', { name: '定子绕组展开' }).click();
  const diagram = page.locator('.winding-diagram');
  const waves = diagram.locator('.emf-wave');
  await expect(waves).toHaveCount(3);
  const curves = async () => waves.evaluateAll(lines => lines.map(line =>
    line.getAttribute('points')!.split(' ').map(point => Number(point.split(',')[1]))));
  const initial = await curves();
  for (const [i, peak] of [48, 96, 0].entries()) {
    expect(initial[i][peak]).toBeCloseTo(137, 9);
    expect(initial[i][peak + 36]).toBeCloseTo(195, 9);
    expect(initial[i][(peak + 72) % 144]).toBeCloseTo(253, 9);
  }
  for (let tick = 1; tick <= 7; tick++) {
    await page.getByRole('button', { name: '单步' }).click();
    await expect(diagram).toHaveAttribute('data-tick', String(tick));
  }
  await expect(diagram.locator('.winding-angle')).toContainText('342.00° 电角');
  const position = await diagram.locator('.winding-cursor').evaluate(node =>
    (node as SVGGElement).transform.baseVal.getItem(0).matrix.e);
  expect(position).toBeCloseTo(14, 6);
  expect(await curves()).toEqual(initial);
  await setValue(page, '手动励磁电流', '0');
  await expect(diagram).toContainText('无励磁');
  await expect(diagram.locator('svg[aria-label="转子磁极"] text')).toHaveCount(0);
  expect(new Set((await curves()).flat())).toEqual(new Set([195]));
  await setValue(page, '手动励磁电流', '100');
  await expect(diagram).toContainText('N 极中心');
  await setValue(page, '给定转速', '0');
  await expect(readout(page, '基波频率')).toHaveText('0.000');
  expect(new Set((await curves()).flat())).toEqual(new Set([195]));
  await expect(diagram.locator('svg[aria-label="转子磁极"] text')).toHaveCount(2);
});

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
  await page.getByRole('button', { name: '定子绕组展开' }).press('Enter');
  const diagram = page.locator('.winding-diagram');
  await expect(diagram).toHaveAttribute('data-tick', '1');
  for (const width of [1280, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByText('A 相')).toBeVisible();
    expect(await diagram.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
});
