import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const time = (page: Page) => page.locator('.toolbar-time');

async function startPreset(page: Page, preset: string) {
  await page.goto('/#/sync');
  await button(page, '动态').click();
  await page.getByRole('combobox', { name: '动态工况' }).selectOption(preset);
  await page.getByText('实验引导与记录', { exact: true }).click();
  await button(page, '应用预设并复位').click();
  await expect(button(page, '单步')).toBeEnabled();
  await expect(time(page)).toHaveText('t = 0.000 s');
  await button(page, '实时趋势与因果').click();
  await expect(page.locator('.trend-panel canvas')).toBeVisible();
}

async function save(page: Page) {
  await button(page, '保存实验').click();
  await expect(page.getByText('已保存至本地浏览器。')).toBeVisible();
}

async function download(page: Page, side: string, format: string) {
  const pending = page.waitForEvent('download');
  await page.getByRole('region', { name: '记录 ' + side }).getByRole('button', { name: '导出 ' + format }).click();
  return readFile(await (await pending).path());
}

test('TC-UI03 双预设独立运行，跨页对齐、导出、隔离导入、恢复与续跑', async ({ page, context, browser }) => {
  test.setTimeout(60000);
  const other = await context.newPage();
  await Promise.all([startPreset(page, 'manual'), startPreset(other, 'pid')]);
  await Promise.all([page, other].map(async lab => {
    await button(lab, '负荷阶跃').click();
    await expect(lab.getByText('负载电阻 1.20 pu')).toBeVisible();
    await expect(lab.locator('.trend-panel')).toHaveAttribute('data-tick', '0');
  }));
  await Promise.all([page, other].map(lab => button(lab, '播放').click()));
  await Promise.all([page, other].map(lab => expect.poll(async () =>
    Number(await lab.locator('.trend-panel').getAttribute('data-samples'))).toBeGreaterThanOrEqual(4)));
  await button(page, '暂停').click();
  await expect(button(page, '单步')).toBeEnabled();
  const stopped = await time(page).innerText();
  const otherTick = Number(await other.locator('.trend-panel').getAttribute('data-tick'));
  await expect.poll(async () => Number(await other.locator('.trend-panel').getAttribute('data-tick'))).toBeGreaterThan(otherTick);
  await expect(time(page)).toHaveText(stopped);
  await button(other, '暂停').click();
  await button(other, '甩负荷').click();
  await expect(other.getByText('负载已断开')).toBeVisible();
  await expect(page.getByText('负载电阻 1.20 pu')).toBeVisible();
  await save(page);
  await save(other);
  await other.close();
  await page.getByRole('link', { name: '实验记录' }).click();
  const a = page.getByRole('combobox', { name: '记录 A' });
  const b = page.getByRole('combobox', { name: '记录 B' });
  await expect(a.locator('option')).toHaveCount(3);
  await a.selectOption({ index: 2 });
  await b.selectOption({ index: 1 });
  await page.getByRole('combobox', { name: '比较量' }).selectOption('machineFrequency');
  await page.getByRole('spinbutton', { name: '结束时间 (s)' }).fill('0.3');
  const rows = page.getByRole('table', { name: '对齐读数' }).locator('tbody tr');
  await expect(rows).toHaveCount(4);
  await expect(rows.last()).toContainText('0.300');
  const csv = (await download(page, 'A', 'CSV')).toString('utf8');
  expect(csv).toContain('machineFrequency [Hz]');
  expect(csv).toContain('"applied",0,0');
  const json = await download(page, 'B', 'JSON');
  const original = JSON.parse(json.toString('utf8'));
  expect(original).toMatchObject({ schemaVersion: 1, modelVersion: '1', presetId: 'sync-dynamic:pid',
    inputs: { governorMode: 'pid', avrMode: 'auto', loadResistance: 1.6 }, stepMs: 2, sampleHz: 10 });
  expect(original.events[0].outcome.appliedTick).toBe(0);
  expect(original.events.at(-1).outcome.appliedTick).toBe(original.final.tick);
  const cells = await rows.last().locator('td').allTextContents();
  expect(Number(cells[4])).toBeCloseTo(original.samples[3].data.machineFrequency, 6);
  expect(Number(cells[5])).toBeCloseTo(Number(cells[4]) - Number(cells[2]), 5);

  const isolated = await browser.newContext();
  try {
    const restored = await isolated.newPage();
    await restored.goto('/#/records');
    const picker = restored.getByRole('combobox', { name: '记录 A' });
    await expect(picker.locator('option')).toHaveCount(1);
    await restored.locator('input[type=file]').setInputFiles({ name: 'pid.json', mimeType: 'application/json', buffer: json });
    await expect(restored.getByText('重放核验通过，已导入至 tick ' + original.final.tick + '。')).toBeVisible();
    await expect(picker).not.toHaveValue(original.id);
    await restored.goto('/#/sync');
    await button(restored, '动态').click();
    await restored.getByRole('combobox', { name: '动态工况' }).selectOption('pid');
    await restored.getByText('实验引导与记录', { exact: true }).click();
    await button(restored, '恢复').click();
    await expect(restored.getByText('负载已断开')).toBeVisible();
    await expect(restored.locator('.control-response')).toHaveAttribute('data-tick', String(original.final.tick));
    await button(restored, '实时趋势与因果').click();
    const cursor = restored.getByRole('combobox', { name: '事件游标' });
    await expect(cursor.locator('option')).toHaveCount(original.events.length + 1);
    await cursor.selectOption({ index: 1 });
    await expect(restored.locator('.trend-readout')).toContainText('tick 0');
    await button(restored, '单步').click();
    await expect(restored.locator('.control-response')).toHaveAttribute('data-tick', String(original.final.tick + 1));
    await button(restored, '复位').click();
    await expect(time(restored)).toHaveText('t = 0.000 s');
    await expect(restored.getByText('负载电阻 1.60 pu')).toBeVisible();
    await expect(cursor.locator('option')).toHaveCount(1);
  } finally {
    await isolated.close();
  }
});

test('P2 恢复同一帧的剖面、磁场、能量流、磁化及 P–Q 运行点', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startPreset(page, 'manual');
  await button(page, '负荷阶跃').click();
  await expect(page.locator('[data-flow="kinetic"]')).toHaveAttribute('data-direction', '-1');
  await button(page, '单步').click();
  await expect(page.locator('.section-view')).toHaveAttribute('data-tick', '1');
  await button(page, '磁化与 P–Q 能力').click();
  await expect(page.locator('.reference-chart')).toHaveCount(2);
  const points = () => page.locator('.reference-chart').evaluateAll(charts => charts.map(chart =>
    [chart.getAttribute('data-x'), chart.getAttribute('data-y')]));
  const initial = await points();
  const rotor = await page.locator('.section-view .magnetic-rotor').getAttribute('transform');
  const kinetic = await page.locator('[data-flow="kinetic"]').getAttribute('data-value');
  await save(page);
  await button(page, '甩负荷').click();
  await expect(page.locator('[data-flow="active"]')).toHaveAttribute('data-direction', '0');
  await expect(page.locator('[data-flow="active"] .energy-pulse')).toHaveCount(0);
  await button(page, '恢复').click();
  await expect(page.getByText(/已恢复至 tick 1/)).toBeVisible();
  await button(page, '磁化与 P–Q 能力').click();
  await expect(page.locator('.reference-chart')).toHaveCount(2);
  await expect(page.locator('.capability-charts [data-tick="1"]')).toHaveCount(2);
  expect(await points()).toEqual(initial);
  await expect(page.locator('.section-view .magnetic-rotor')).toHaveAttribute('transform', rotor!);
  await expect(page.locator('.section-view .magnetic-rotor')).toHaveCSS('transform', 'none');
  await expect(page.locator('.section-view .field-lines path')).toHaveCount(12);
  await expect(page.locator('.energy-flow')).toHaveAttribute('data-tick', '1');
  await expect(page.locator('[data-flow="kinetic"]')).toHaveAttribute('data-value', kinetic!);
  await expect(page.locator('[data-flow="kinetic"] .energy-pulse')).toBeHidden();
  await expect(page.getByText(/固定 Vt = 1 pu/)).toBeVisible();
});
