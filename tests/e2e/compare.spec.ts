import { expect, test } from '@playwright/test';

test('P09 课程样例复验励磁、转速、滑差与机端功率', async ({ page }) => {
  await page.goto('/#/compare');
  const course = page.locator('.compare-course');
  await course.locator('summary').first().click();
  const chart = course.getByRole('figure', { name: '机端功率对照' });
  const machines = page.locator('.compare-machine');
  const rows = [
    ['低于同步速', '1470.000', '2.000', '100.000', '250.000', '3.939', '-7.082', '-0.988', '-4.423'],
    ['同步点', '1500.000', '0.000', '100.000', '250.000', '3.939', '-0.021', '-0.988', '-3.205'],
    ['高于同步速', '1530.000', '-2.000', '100.000', '250.000', '3.939', '7.203', '-0.988', '-4.683'],
    ['提高励磁', '1530.000', '-2.000', '109.933', '250.105', '4.069', '7.203', '-0.255', '-4.683'],
  ];
  for (const [name, speed, slip, field, rpm, ...powers] of [...rows, rows[3]]) {
    const button = course.getByRole('button', { name: new RegExp(name) });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(chart).toHaveAttribute('data-tick', '500');
    await expect(page.locator('.machine-compare')).toHaveAttribute('data-applied-tick', '0');
    await expect(chart.locator('output')).toHaveText(powers);
    await expect(machines.first()).toContainText(field + 'A');
    await expect(machines.first()).toContainText(rpm + 'rpm');
    await expect(machines.last()).toContainText(speed + 'rpm');
    await expect(machines.last()).toContainText(slip + '%');
    const bar = chart.locator('.compare-axis > div').nth(1);
    expect(await bar.evaluate(node => parseFloat(node.style.left) < 50)).toBe(Number(powers[1]) < 0);
    if (name === '同步点') {
      await expect(course).toContainText('折算转子电流 0.000000 pu');
      await expect(course).toContainText('磁化支路吸收 3.082 Mvar');
    }
  }
  await course.getByText('查看解释与应用范围').click();
  await expect(course).toContainText('强网直连');
  await page.setViewportSize({ width: 375, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '单步' }).click();
  await expect(chart).toHaveAttribute('data-tick', '501');
  await expect(course.locator('.compare-result')).toBeEmpty();
});

test('TC-UI03 同步播放、共同边界、独立复位与追赶', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/compare');
  const lab = page.getByRole('region', { name: '双机对比实验' });
  const sync = lab.getByRole('region', { name: '同步机', exact: true });
  const cage = lab.getByRole('region', { name: '鼠笼异步机' });
  const step = lab.getByRole('button', { name: '单步' });
  await expect(sync).toContainText('3.939');
  await expect(cage).toContainText('7.203');
  await expect(lab.locator('.compare-delta')).toContainText('ΔQ -3.695 Mvar');
  await step.click();
  await expect(cage).toHaveAttribute('data-tick', '1');
  await expect(lab.locator('.compare-gap')).toHaveCount(0);
  await lab.getByRole('button', { name: /同步施加/ }).click();
  await expect(lab).toHaveAttribute('data-applied-tick', '1');
  await expect(sync.getByRole('spinbutton')).toHaveValue('110');
  await expect(cage.getByRole('spinbutton')).toHaveValue('1500');
  await expect(cage).toContainText('同步 · 相对静止');
  await lab.getByRole('combobox').selectOption('2');
  await lab.getByRole('button', { name: '播放', exact: true }).click();
  await expect.poll(async () => Number(await sync.getAttribute('data-tick'))).toBeGreaterThan(100);
  await lab.getByRole('button', { name: '暂停', exact: true }).click();
  const reset = lab.getByRole('button', { name: '复位同步机' });
  await expect(reset).toBeEnabled();
  const held = await cage.getAttribute('data-tick');
  await expect(sync).toHaveAttribute('data-tick', held!);
  await reset.click();
  await expect(sync).toHaveAttribute('data-generation', '1');
  await expect(sync).toHaveAttribute('data-tick', '0');
  await expect(cage).toHaveAttribute('data-tick', held!);
  await expect(cage).toHaveAttribute('data-generation', '0');
  await expect(sync.locator('.compare-gap')).toContainText('重放缺失区间');
  await expect(lab.locator('.compare-delta')).toHaveCount(0);
  await expect(step).toBeDisabled();
  await lab.getByRole('button', { name: '对齐到较晚时刻' }).click();
  await expect(sync).toHaveAttribute('data-tick', held!);
  await expect(lab.locator('.compare-gap')).toHaveCount(0);
  await expect(lab.locator('.compare-delta')).toBeVisible();
  await lab.getByRole('button', { name: '复位', exact: true }).click();
  await expect(cage).toHaveAttribute('data-tick', '0');
  await expect(sync).toHaveAttribute('data-tick', '0');
  expect(errors).toEqual([]);
});

test('双机独立设定、窄屏布局、减少动态效果与离开后释放 Worker', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/compare');
  const lab = page.locator('.machine-compare');
  const inputs = lab.getByRole('spinbutton');
  await expect(inputs).toHaveCount(2);
  for (const width of [1280, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await inputs.last().fill('1470');
  await inputs.last().press('Enter');
  await expect(lab.locator('.slip-motion')).toContainText('转子滞后');
  await expect(inputs.first()).toHaveValue('100');
  await expect(lab.locator('.magnetic-rotor')).toHaveCSS('transform', 'none');
  await expect(lab.locator('.slip-rotor')).toHaveCSS('transform', 'none');
  await lab.getByRole('button', { name: '播放', exact: true }).click();
  await page.getByRole('link', { name: '返回首页' }).click();
  await expect(lab).toHaveCount(0);
  await expect.poll(() => page.workers().length).toBe(0);
  await page.goBack();
  await expect(inputs.last()).toHaveValue('1530');
  await expect(lab.locator('.compare-machine').first()).toHaveAttribute('data-tick', '0');
});
