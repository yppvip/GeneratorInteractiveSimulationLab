import { expect, test } from '@playwright/test';

test('在浏览器中打开实验室入口', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle('发电机原理交互式仿真实验室 · GIS Lab');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.getByRole('heading', {
    name: '发电机原理交互式仿真实验室',
    level: 1,
    exact: true,
  })).toBeVisible();
  expect(pageErrors).toEqual([]);
});
 
test('键盘访问全部入口，刷新和返回时保留导航位置', async ({ page }) => {
  await page.goto('/');
  const entries = page.getByRole('navigation', { name: '实验室导航' }).getByRole('link');
  await expect(entries).toHaveCount(5);
  await page.getByRole('link', { name: '探索水轮发电机' }).focus();
  for (let index = 0; index < 5; index++) {
    await page.keyboard.press('Tab');
    const entry = entries.nth(index);
    await expect(entry).toBeFocused();
    const title = await entry.locator('strong').innerText();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: title })).toBeFocused();
    if (title === '水轮发电机') await expect(page.getByRole('region', { name: '水轮机工作台' })).toBeVisible();
    else if (title === '同步发电机') await expect(page.getByRole('region', { name: '同步机空载实验' })).toBeVisible();
    else if (title === '异步发电机') await expect(page.getByRole('region', { name: '鼠笼异步机实验' })).toBeVisible();
    else if (title === '发电机对比') await expect(page.getByRole('region', { name: '双机对比实验' })).toBeVisible();
    else await expect(page.getByRole('navigation', { name: '风电分支' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.goBack();
    await expect(entry).toBeFocused();
  }
});

test('指南、实验室切换和返回首页适应不同宽度', async ({ page }) => {
  for (const width of [1280, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/#/unknown');
    const guide = page.getByRole('button', { name: '使用指南' });
    await guide.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(guide).toBeFocused();
    await page.getByRole('link', { name: '探索水轮发电机' }).click();
    await page.getByRole('link', { name: '风力发电' }).click();
    await expect(page.getByRole('heading', { name: '风力发电' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole('link', { name: '返回首页' }).click();
    await expect(page.getByRole('heading', { name: '实验室导航' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
