import { expect, test } from '@playwright/test';

const routes = [
  ['turbine', '风轮', ['机械轴'], '低风速'],
  ['dfig', '双馈异步机 DFIG', ['机械轴', '定子交流', '转子交流'], '双向功率'],
  ['pmsg', '永磁同步机 PMSG', ['机械轴', '机端交流', '网侧交流'], '全功率变流器'],
] as const;

test('TC-UI01 键盘进入风电分支，前进和后退恢复当前项与焦点', async ({ page }) => {
  await page.goto('/');
  const entry = page.getByRole('link', { name: /风力发电/ });
  await expect(entry).toContainText('查看风电方案');
  await entry.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: '风力发电', exact: true })).toBeFocused();
  const links = page.getByRole('navigation', { name: '风电分支' }).getByRole('link');
  await expect(links).toHaveCount(3);
  await expect(links.first()).toHaveAttribute('aria-current', 'page');
  for (const [i, [id, name]] of routes.entries()) {
    if (i === 0) await page.keyboard.press('Tab');
    else for (let n = 3; n > i; n--) await page.keyboard.press('Shift+Tab');
    await expect(links.nth(i)).toBeFocused();
    await expect(links.nth(i)).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/#/wind/' + id);
    await expect(page.getByRole('heading', { name, exact: true })).toBeFocused();
    await expect(links.nth(i)).toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await expect(page).toHaveURL('/#/wind');
    await expect(page.getByRole('heading', { name: '风轮', exact: true })).toBeFocused();
    await expect(links.first()).toHaveAttribute('aria-current', 'page');
    await page.goForward();
    await expect(page.getByRole('heading', { name, exact: true })).toBeFocused();
    await page.goBack();
    await expect(page.getByRole('heading', { name: '风轮', exact: true })).toBeFocused();
  }
  await page.goBack();
  await expect(entry).toBeFocused();
});

test('P10 三个分支可直达和刷新，标明端口及模型边界，无仿真输出', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const [id, name, ports, detail] of routes) {
    await page.goto('/#/wind/' + id);
    await page.reload();
    await expect(page).toHaveTitle('风力发电 · GIS Lab');
    const nav = page.getByRole('navigation', { name: '风电分支' });
    await expect(nav.locator('[aria-current="page"]')).toHaveText(name);
    const article = page.getByRole('article', { name });
    await expect(article).toContainText('Phase 10 · 接口预留 · 方案版本 1 · 仿真未开放');
    await expect(article).toContainText(detail);
    await expect(article).toContainText('模型边界');
    await expect(article.getByRole('listitem')).toHaveText([...ports]);
    await expect(page.locator('.simulation-toolbar, .metric, canvas, output')).toHaveCount(0);
    expect(page.workers()).toHaveLength(0);
    for (const width of [1280, 768, 375]) {
      await page.setViewportSize({ width, height: width === 1280 ? 720 : 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
  await page.goto('/#/wind/unknown');
  await expect(page.getByRole('heading', { name: '实验室导航' })).toBeVisible();
  expect(errors).toEqual([]);
});
