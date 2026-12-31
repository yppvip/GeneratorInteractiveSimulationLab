import { expect, test } from '@playwright/test';

test('TC-UI02 倍速运行跨相位折返，旋转场、转子、波形和仪表保持同一帧', async ({ page }) => {
  await page.goto('/#/induction');
  const play = page.getByRole('button', { name: '播放', exact: true });
  const scene = page.locator('.slip-scene');
  await expect(scene).toHaveAttribute('data-tick', '0');
  await page.getByRole('combobox', { name: '播放倍率' }).selectOption('2');
  await play.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(play).toBeFocused();
  await expect(play).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeFocused();
  const result = await page.evaluate(async () => {
    const panels = [...document.querySelectorAll<HTMLElement>(
      '.slip-scene, .lab-readings, .induction-balance, .load-charts, .phase-waveform',
    )];
    const time = document.querySelector('.toolbar-time')!;
    const angle = (selector: string) => Number(document.querySelector(selector)!.getAttribute('transform')!.slice(7, -1));
    const deviation = (actual: number, expected: number) => Math.abs((actual - expected + 900) % 360 - 180);
    let last = 0;
    let frames = 0;
    let maxError = 0;
    let mismatches = 0;
    const end = performance.now() + 5000;
    while (last < 300 && performance.now() < end) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const tick = Number(panels[0].dataset.tick);
      if (tick === last) continue;
      frames++;
      if (tick < last || panels.some(panel => Number(panel.dataset.tick) !== tick)
        || time.textContent !== 't = ' + (tick * 0.002).toFixed(3) + ' s') mismatches++;
      maxError = Math.max(maxError, deviation(angle('.slip-field'), tick * 0.72),
        deviation(angle('.slip-rotor'), tick * 0.72 * 1530 / 1500));
      last = tick;
    }
    return { last, frames, mismatches, maxError };
  });
  await page.keyboard.press('Enter');
  await expect(page.locator('.toolbar-status')).toHaveText('已暂停');
  expect(result.last).toBeGreaterThanOrEqual(300);
  expect(result.frames).toBeGreaterThan(1);
  expect(result.mismatches).toBe(0);
  expect(result.maxError).toBeLessThan(1e-6);
  const tick = Number(await scene.getAttribute('data-tick'));
  const rotor = scene.locator('.slip-rotor');
  const stopped = await rotor.getAttribute('transform');
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(rotor).toHaveAttribute('transform', stopped!);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(scene).toHaveAttribute('data-tick', String(tick + 1));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(rotor).toHaveCSS('transform', 'none');
  await expect(page.locator('.lab-readings')).toHaveAttribute('data-tick', String(tick + 1));
  await page.getByRole('button', { name: '复位', exact: true }).click();
  await expect(scene).toHaveAttribute('data-tick', '0');
  await expect(page.locator('.phase-waveform[data-tick="0"]')).toHaveCount(2);
});

test('TC-UI01 窄屏键盘输入错误关联单位与可读说明，撤销后可继续操作', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/#/induction');
  const speed = page.getByRole('spinbutton', { name: '异步机转速给定' });
  await expect(speed).toBeEnabled();
  await speed.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('1651');
  await page.keyboard.press('Enter');
  await expect(speed).toHaveAttribute('aria-invalid', 'true');
  await expect(speed).toHaveAccessibleDescription(/1350～1650 rpm/);
  await expect(speed).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(speed).toHaveValue('1530');
  await expect(speed).not.toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('slider', { name: '调节异步机转速' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(speed).toHaveValue('1350');
  await expect(page.locator('.slip-motion')).toContainText('转子滞后');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
