import { expect, test } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

test.use({ serviceWorkers: 'block' });

test('TC-OFF 冷启动、全部实验场景、动态资源及本机记录导出', async ({ page, context, baseURL, browser }) => {
  test.setTimeout(60000);
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  const errors: string[] = [];
  const assets = new Set<string>();
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    external.push(url.href);
    return route.abort('internetdisconnected');
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (!response.ok()) errors.push(response.url() + ' ' + response.status());
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/assets/')) assets.add(path.slice('/assets/'.length));
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const step = async () => {
    await expect(page.locator('.toolbar-time')).toHaveText('t = 0.000 s');
    await button('单步').click();
    await expect(page.locator('.toolbar-time')).toHaveText('t = 0.002 s');
  };

  await page.goto('/');
  await expect(page.getByRole('navigation', { name: '实验室导航' }).getByRole('link')).toHaveCount(5);
  await page.getByRole('link', { name: /水轮发电机/ }).last().click();
  await step();
  await button('独立转子').click();
  await step();

  await page.goto('/#/sync');
  for (const mode of ['空载', '恒速带载', '孤网', '并网']) {
    await button(mode).click();
    await step();
  }
  await button('动态').click();
  const preset = page.getByRole('combobox', { name: '动态工况' });
  for (const name of ['manual', 'pid', 'droop', 'oscillating', 'release', 'grid']) {
    await preset.selectOption(name);
    await step();
  }
  await button('实时趋势与因果').click();
  await expect(page.locator('.trend-panel canvas')).toBeVisible();
  await button('磁化与 P–Q 能力').click();
  await expect(page.locator('.capability-charts canvas').first()).toBeVisible();
  await page.getByText('实验引导与记录', { exact: true }).click();
  await button('保存实验').click();
  await expect(page.getByText('已保存至本地浏览器。')).toBeVisible();
  await page.getByRole('link', { name: '实验记录' }).click();
  const record = page.getByRole('combobox', { name: '记录 A' });
  await expect(record.locator('option')).toHaveCount(2);
  await record.selectOption({ index: 1 });
  for (const format of ['CSV', 'JSON']) {
    const pending = page.waitForEvent('download');
    await page.getByRole('region', { name: '记录 A' }).getByRole('button', { name: '导出 ' + format }).click();
    const data = await readFile(await (await pending).path(), 'utf8');
    if (format === 'CSV') expect(data).toContain('activePower [MW]');
    else expect(JSON.parse(data)).toMatchObject({ schemaVersion: 1, presetId: 'sync-dynamic:grid', final: { tick: 1 } });
  }

  await page.goto('/#/induction');
  await step();
  await page.goto('/#/compare');
  await step();
  await expect(page.locator('.compare-machine[data-tick="1"]')).toHaveCount(2);
  await page.goto('/#/wind/dfig');
  await expect(page.getByText(/仿真未开放/)).toBeVisible();
  await expect.poll(() => page.workers().length).toBe(0);
  const expected = await readdir(join(process.env.GIS_RELEASE_DIR ?? '.', 'dist', 'assets'));
  expect([...assets].sort()).toEqual(expected.sort());
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
  console.log({ browser: browser.version(), loadedAssets: assets.size, externalRequests: external.length, errors: errors.length });
});
