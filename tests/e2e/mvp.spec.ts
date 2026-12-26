import { expect, test, type Page } from '@playwright/test';

async function openLoad(page: Page) {
  await page.goto('/');
  await page.getByRole('link', { name: '同步发电机' }).click();
  await page.getByRole('button', { name: '恒速带载' }).click();
  await expect(page.getByRole('combobox', { name: '负载类型' })).toBeEnabled();
}

test('TC-M07 三种支路的指向、相位和功率读数同步', async ({ page }) => {
  await openLoad(page);
  const branch = page.getByRole('combobox', { name: '负载类型' });
  const triangle = page.getByRole('figure', { name: '功率三角形' });
  const phasor = page.getByRole('figure', { name: '机端相量' });
  for (const [type, direction, expectedQ] of [
    ['R', '同相', 0], ['RL', '电流滞后', 0.771545], ['RC', '电流超前', -1.225340],
  ] as const) {
    await branch.selectOption(type);
    await expect(phasor.getByText(direction)).toBeVisible();
    await expect(triangle.getByText(expectedQ.toFixed(4) + ' Mvar')).toBeVisible();
    const vector = triangle.locator('.reactive-vector');
    const [y1, y2] = await vector.evaluate(line => [Number(line.getAttribute('y1')), Number(line.getAttribute('y2'))]);
    expect(Math.sign(y1 - y2)).toBe(Math.sign(expectedQ));
    const meter = page.getByText('机端无功', { exact: true }).locator('..').locator('.metric-value');
    await expect(meter).toHaveText(expectedQ.toFixed(6));
  }
  await phasor.focus();
  await page.keyboard.press('Tab');
  await expect(triangle).toBeFocused();
  await branch.selectOption('open');
  await expect(phasor.getByText('相位差未定义')).toBeVisible();
  await expect(triangle.getByText('—')).toBeVisible();
  await expect(page.getByRole('table', { name: '游标电流' })).toContainText('0.00 A');
});

test('TC-UI02 冻结相量、键盘游标、单步及复位清理', async ({ page }) => {
  await openLoad(page);
  const voltage = page.getByRole('figure', { name: '三相电压波形' });
  const current = page.getByRole('figure', { name: '三相电流波形' });
  const cursor = voltage.getByRole('slider', { name: '电压游标' });
  await expect(cursor).toHaveValue('96');
  await voltage.getByRole('combobox', { name: '周期数' }).selectOption('3');
  await expect(cursor).toHaveValue('288');
  await cursor.press('End');
  await expect(voltage.getByText(/游标相对时间/)).toContainText('30.000 ms');
  await cursor.press('Home');
  await expect(voltage.getByText(/游标相对时间/)).toContainText('-30.000 ms');
  const before = await voltage.locator('polyline').first().getAttribute('points');
  await voltage.getByRole('button', { name: '冻结波形' }).click();
  await page.getByRole('button', { name: '单步' }).click();
  await expect(current).toHaveAttribute('data-tick', '1');
  await expect(voltage).toHaveAttribute('data-tick', '0');
  await expect(voltage.locator('polyline').first()).toHaveAttribute('points', before!);
  await voltage.getByRole('button', { name: '恢复跟随' }).click();
  await expect(voltage).toHaveAttribute('data-tick', '1');
  await expect(voltage.locator('polyline').first()).not.toHaveAttribute('points', before!);
  await voltage.getByRole('button', { name: '冻结波形' }).click();
  await page.getByRole('button', { name: '复位' }).click();
  await expect(voltage).toHaveAttribute('data-tick', '0');
  await expect(cursor).toHaveValue('96');
  await expect(voltage.getByRole('button', { name: '冻结波形' })).toBeVisible();
});

test('TC-UI01 负载工作台与图表在桌面、平板和窄屏可读', async ({ page }) => {
  await openLoad(page);
  for (const [width, height] of [[1280, 720], [768, 900], [375, 820]]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole('table', { name: '相量读数' })).toBeVisible();
    await expect(page.getByRole('slider', { name: '电流游标' })).toBeVisible();
  }
});
