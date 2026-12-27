import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function guide(page: Page) {
  await page.getByText('实验引导与记录', { exact: true }).click();
  await expect(button(page, '保存实验')).toBeEnabled();
}

test('TC-UI03 预设、同 tick 事件、刷新后恢复和继续执行', async ({ page }) => {
  await page.goto('/#/sync');
  await button(page, '动态').click();
  await guide(page);
  await expect(page.getByText('观察负荷增加后的频率响应')).toBeVisible();
  await page.getByText('查看解释').click();
  await expect(page.getByText(/手动模式保持导叶/)).toBeVisible();
  await button(page, '负荷阶跃').click();
  await expect(page.getByText('负载电阻 1.20 pu')).toBeVisible();
  await button(page, '应用预设并复位').click();
  await expect(page.getByText('负载电阻 1.60 pu')).toBeVisible();
  await button(page, '负荷阶跃').click();
  await expect(page.getByText('负载电阻 1.20 pu')).toBeVisible();
  await button(page, '单步').click();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
  await button(page, '甩负荷').click();
  await expect(page.getByText('负载已断开')).toBeVisible();
  await button(page, '保存实验').click();
  await expect(page.getByText('已保存至本地浏览器。')).toBeVisible();
  await page.reload();
  await button(page, '动态').click();
  await guide(page);
  await expect(page.locator('.experiment-index')).toContainText('2 ms · tick 1 · 2 条事件');
  await button(page, '恢复').click();
  await expect(page.getByText(/已恢复至 tick 1/)).toBeVisible();
  await expect(page.getByText('负载已断开')).toBeVisible();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
  await button(page, '实时趋势与因果').click();
  await expect(page.getByRole('combobox', { name: '事件游标' }).locator('option')).toHaveCount(3);
  await button(page, '单步').click();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.004 s');
  await button(page, '复位').click();
  await expect(page.getByText('负载电阻 1.60 pu')).toBeVisible();
  await page.getByRole('combobox', { name: '动态工况' }).selectOption('pid');
  await guide(page);
  await expect(button(page, '恢复')).toHaveCount(0);
});

test('TC-UI03 配额不足保留内存记录，可下载 JSON 且恢复后同 tick 可继续发命令', async ({ page }) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException('quota', 'QuotaExceededError'); };
  });
  await page.goto('/#/hydro');
  await guide(page);
  const slider = page.getByRole('slider', { name: '调节导叶开度' });
  await slider.press('Home');
  await expect(page.getByText('无流量')).toBeVisible();
  await button(page, '保存实验').click();
  await expect(page.getByText(/存储空间不足/)).toBeVisible();
  const download = page.waitForEvent('download');
  await button(page, '下载 JSON').click();
  const record = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(record).toMatchObject({ schemaVersion: 1, modelVersion: '1', inputs: { gateCommand: 0.7 },
    initial: { tick: 0 }, final: { tick: 0, data: { flow: 0 } } });
  expect(record.events[0].outcome).toMatchObject({ status: 'applied', appliedTick: 0, event: { patch: { gateCommand: 0 } } });
  await button(page, '应用预设并复位').click();
  await expect(page.getByText('无流量')).toHaveCount(0);
  await button(page, '恢复').click();
  await expect(page.getByText('无流量')).toBeVisible();
  await slider.press('End');
  await expect(page.getByText('25.000', { exact: true })).toBeVisible();
  for (const width of [1280, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test('TC-UI03 记录损坏时拒绝切换并保留当前实验', async ({ page }) => {
  await page.goto('/#/sync');
  await guide(page);
  await button(page, '单步').click();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
  await button(page, '保存实验').click();
  await expect(page.getByText('已保存至本地浏览器。')).toBeVisible();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('gis-lab-experiments');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('records', 'readwrite');
    const records = tx.objectStore('records');
    const query = records.getAll();
    query.onsuccess = () => {
      const record = query.result[0];
      record.final.data.poleFlux = 999;
      records.put(record);
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  });
  await button(page, '单步').click();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.004 s');
  await button(page, '恢复').click();
  await expect(page.getByText(/恢复失败/)).toBeVisible();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.004 s');
  await button(page, '单步').click();
  await expect(page.locator('.toolbar-time')).toHaveText('t = 0.006 s');
});
