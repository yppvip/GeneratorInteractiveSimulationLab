import { expect, test, type Page } from '@playwright/test';

function metric(page: Page, label: string) {
  return page.locator('dl.metric').filter({ has: page.getByText(label, { exact: true }) }).locator('.metric-value');
}

async function openLoad(page: Page) {
  await page.goto('/#/sync');
  await page.getByRole('button', { name: '恒速带载' }).click();
  await expect(page.getByRole('combobox', { name: '负载类型' })).toBeEnabled();
}

test('TC-M09 恒速切换三种负载和开路，核对机端与理想驱动功率', async ({ page }) => {
  await openLoad(page);
  const branch = page.getByRole('combobox', { name: '负载类型' });
  await expect(page.getByText(/理想驱动保持给定转速/)).toBeVisible();
  await expect(page.getByText('10 MVA · 6.3 kV · 50 Hz')).toBeVisible();
  for (const [type, active, reactive, shaft] of [
    ['R', '3.936620', '0.000000', '3.985828'],
    ['RL', '3.086182', '0.771545', '3.124759'],
    ['RC', '4.901360', '-1.225340', '4.962627'],
  ]) {
    await branch.selectOption(type);
    await expect(metric(page, '机端有功')).toHaveText(active);
    await expect(metric(page, '机端无功')).toHaveText(reactive);
    await expect(metric(page, '所需轴功率')).toHaveText(shaft);
    await expect(metric(page, '基波频率')).toHaveText('50.000');
    const loss = Number(await metric(page, '电枢铜损').innerText());
    expect(Math.abs(Number(shaft) - Number(active) - loss)).toBeLessThan(2e-6);
  }
  await branch.selectOption('open');
  await expect(metric(page, '线电流有效值')).toHaveText('0.000');
  await expect(metric(page, '线电压有效值')).toHaveText('6300.000');
  await expect(metric(page, '功率因数')).toHaveText('—');
  await expect(metric(page, '所需轴功率')).toHaveText('0.000000');
});

test('TC-UI01 步边界切换感抗、容抗和励磁，结构修改重建工况', async ({ page }) => {
  await openLoad(page);
  const branch = page.getByRole('combobox', { name: '负载类型' });
  await page.getByRole('button', { name: '单步' }).click();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
  await branch.selectOption('RL');
  await expect(page.getByText('参数已在 tick 1 生效')).toBeVisible();
  const inductance = page.getByRole('spinbutton', { name: '额定感抗' });
  await inductance.fill('0');
  await inductance.press('Enter');
  await expect(metric(page, '机端无功')).toHaveText('0.000000');
  await branch.selectOption('RC');
  const capacitance = page.getByRole('spinbutton', { name: '额定容抗' });
  await capacitance.fill('0');
  await capacitance.press('Enter');
  await expect(capacitance).toHaveAttribute('aria-invalid', 'true');
  await expect(metric(page, '机端无功')).toHaveText('-1.225340');
  await capacitance.press('Escape');
  const field = page.getByRole('spinbutton', { name: '手动励磁电流' });
  await field.fill('0');
  await field.press('Enter');
  await expect(metric(page, '机端有功')).toHaveText('0.000000');
  await expect(metric(page, '功率因数')).toHaveText('—');
  await page.getByRole('button', { name: '复位' }).click();
  await expect(branch).toHaveValue('R');
  await expect(field).toHaveValue('100');
  await page.getByRole('button', { name: '单步' }).click();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
  const resistance = page.getByRole('spinbutton', { name: '电枢电阻' });
  await resistance.fill('0');
  await resistance.press('Enter');
  await expect(metric(page, '电枢铜损')).toHaveText('0.000000');
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.000 s');
});

test('零速开路拒绝带载，恢复转速后可再次接入，切回空载场景隔离状态', async ({ page }) => {
  await openLoad(page);
  const branch = page.getByRole('combobox', { name: '负载类型' });
  await branch.selectOption('open');
  const shaft = page.getByRole('spinbutton', { name: '给定转速' });
  await shaft.fill('0');
  await shaft.press('Enter');
  await expect(metric(page, '基波频率')).toHaveText('0.000');
  await branch.selectOption('RC');
  await expect(page.getByText('带载频率须在 0.50～1.30 pu 内。')).toBeVisible();
  await expect(branch).toHaveValue('open');
  await shaft.fill('250');
  await shaft.press('Enter');
  await expect(metric(page, '基波频率')).toHaveText('50.000');
  await branch.selectOption('RC');
  await expect(metric(page, '机端无功')).toHaveText('-1.225340');
  await page.getByRole('button', { name: '空载', exact: true }).click();
  await expect(metric(page, '线电压有效值')).toHaveText('6300.000');
  await expect(page.getByRole('combobox', { name: '负载类型' })).toHaveCount(0);
});
