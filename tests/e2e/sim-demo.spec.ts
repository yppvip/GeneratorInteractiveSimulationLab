import { expect, test } from '@playwright/test';
import type { WorkerSnapshot } from '../../src/sim/contracts/worker';

test('Worker 单步、扭矩命令、倍速和暂停读数使用同一仿真时间', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/hydro');
  await page.getByRole('button', { name: '独立转子' }).click();
  await expect(page.getByRole('spinbutton', { name: '轴输入扭矩' })).toBeEnabled();
  const toolbar = page.getByRole('group', { name: '仿真工具栏' });
  const status = toolbar.getByRole('status');
  const time = toolbar.locator('.toolbar-time');
  const torque = page.getByRole('spinbutton', { name: '轴输入扭矩' });
  const readings = page.getByRole('region', { name: '转子读数' });
  const velocity = readings.getByText('转子速度').locator('..').locator('.metric-value');
  const energy = readings.getByText('动能').locator('..').locator('.metric-value');
  await expect(status).toHaveText('就绪');
  expect(page.workers()).toHaveLength(1);
  await expect(torque).toHaveValue('0.12');
  await expect(velocity).toHaveText('1.000000');
  await toolbar.getByRole('button', { name: '单步' }).click();
  await expect(time).toHaveText('t = 0.002 s');
  await expect(velocity).toHaveText('1.000040');
  await expect(energy).toHaveText('30.002400');
  await torque.fill('0');
  await torque.press('Enter');
  await expect(page.getByText('扭矩已在 tick 1 生效')).toBeVisible();
  await expect(time).toHaveText('t = 0.002 s');
  await toolbar.getByRole('button', { name: '单步' }).click();
  await expect(time).toHaveText('t = 0.004 s');
  await expect(velocity).toHaveText('1.000040');
  await toolbar.getByRole('button', { name: '复位' }).click();
  await expect(status).toHaveText('就绪');
  await expect(torque).toHaveValue('0.12');
  await expect(page.getByText(/扭矩已在/)).toHaveCount(0);
  await toolbar.getByLabel('播放倍率').selectOption('2');
  await expect(toolbar.getByLabel('播放倍率')).toHaveValue('2');
  await toolbar.getByRole('button', { name: '播放' }).click();
  await expect(time).not.toHaveText('t = 0.000 s');
  await toolbar.getByRole('button', { name: '暂停' }).click();
  await expect(status).toHaveText('已暂停');
  const seconds = Number((await time.innerText()).split(' ')[2]);
  expect(seconds).toBeGreaterThan(0);
  const speed = 1 + 0.02 * seconds;
  await expect(velocity).toHaveText(speed.toFixed(6));
  await expect(energy).toHaveText((30 * speed ** 2).toFixed(6));
  await page.getByRole('link', { name: '同步发电机' }).click();
  await expect.poll(() => page.workers().length).toBe(0);
  expect(errors).toEqual([]);
});

test('可见性变化暂停运行，恢复可见后保留暂停状态直到再次播放', async ({ page }) => {
  await page.goto('/#/hydro');
  const toolbar = page.getByRole('group', { name: '仿真工具栏' });
  const status = toolbar.getByRole('status');
  const time = toolbar.locator('.toolbar-time');
  await toolbar.getByRole('button', { name: '播放' }).click();
  await expect(time).not.toHaveText('t = 0.000 s');
  const visibility = (hidden: boolean) => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await visibility(true);
  await expect(status).toHaveText('已暂停');
  await expect(page.getByText('窗口隐藏，仿真已暂停。')).toBeVisible();
  const paused = await time.innerText();
  await visibility(false);
  await expect(status).toHaveText('已暂停');
  await expect(time).toHaveText(paused);
  await toolbar.getByRole('button', { name: '播放' }).click();
  await expect(time).not.toHaveText(paused);
});

test('复位后重投旧代际快照和旧命令，当前读数及命令状态保持隔离', async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: unknown) {
      const command = message as { type: string; scene?: { modelId: string } };
      if (command.type === 'init' && command.scene?.modelId === 'hydro-rotor') {
        this.addEventListener('message', (event: MessageEvent<WorkerSnapshot>) => {
          if (event.data.generation === 0) {
            const old = event.data;
            window.addEventListener('replay-old', () => {
              this.dispatchEvent(new MessageEvent('message', { data: { ...old, seq: 9999 } }));
              post.call(this, {
                schemaVersion: old.schemaVersion, runId: old.runId, generation: old.generation,
                seq: 9999, type: 'step',
              });
            }, { once: true });
          }
        }, { once: true });
      }
      post.call(this, message);
    };
  });
  await page.goto('/#/hydro');
  await page.getByRole('button', { name: '独立转子' }).click();
  await expect(page.getByRole('spinbutton', { name: '轴输入扭矩' })).toBeEnabled();
  const toolbar = page.getByRole('group', { name: '仿真工具栏' });
  const time = toolbar.locator('.toolbar-time');
  const step = toolbar.getByRole('button', { name: '单步' });
  await step.click();
  await expect(time).toHaveText('t = 0.002 s');
  await toolbar.getByRole('button', { name: '复位' }).click();
  await expect(toolbar.getByRole('status')).toHaveText('就绪');
  await page.evaluate(() => window.dispatchEvent(new Event('replay-old')));
  await step.click();
  await expect(time).toHaveText('t = 0.002 s');
  await step.click();
  await expect(time).toHaveText('t = 0.004 s');
  await expect(page.getByText('1.000080')).toBeVisible();
});
