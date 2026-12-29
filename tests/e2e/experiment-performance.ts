// TC-PERF runs separately from the parallel browser regression to avoid competing for the wall clock.
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpus, release, totalmem } from 'node:os';
import { readdir } from 'node:fs/promises';
import { chromium, type Page } from '@playwright/test';

function p95(values: number[]) {
  assert.ok(values.length);
  return values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
}

async function prepare(page: Page, url: string) {
  if (compare) {
    await page.goto(url + '#/compare');
    await page.locator('.compare-machine').last().waitFor();
    return;
  }
  await page.goto(url + '#/sync');
  await page.getByRole('button', { name: '动态', exact: true }).click();
  await page.getByRole('button', { name: '实时趋势与因果' }).click();
  await page.locator('.trend-panel canvas').waitFor();
  await page.getByRole('combobox', { name: '时间窗口' }).selectOption('60');
  await page.getByRole('button', { name: '磁化与 P–Q 能力' }).click();
  await page.locator('.capability-charts canvas').first().waitFor();
}

async function measure(page: Page, offset: number) {
  const session = await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  const resources = async () => {
    const { metrics } = await session.send('Performance.getMetrics');
    const value = (name: string) => metrics.find(metric => metric.name === name)!.value;
    return { heapBytes: value('JSHeapUsedSize'), nodes: value('Nodes'), workers: page.workers().length };
  };
  const before = await resources();
  const result = await page.evaluate(async offset => {
    const lab = document.querySelector<HTMLElement>('.machine-compare');
    const common = lab?.querySelector<HTMLButtonElement>('.compare-actions button');
    const panel = document.querySelector<HTMLElement>(lab ? '.compare-machine' : '.trend-panel')!;
    const gate = document.querySelector<HTMLInputElement>('.control-panel input[type=number]')!;
    const response = document.querySelector<HTMLElement>('.control-response')!;
    const play = document.querySelector<HTMLButtonElement>('.toolbar-play')!;
    const views = [...document.querySelectorAll<HTMLElement>(lab
      ? '.compare-machine, .slip-scene'
      : '.control-actions, .control-panel[data-tick], .section-view, .energy-flow, .trend-panel, .capability-charts [data-tick]')];
    const time = document.querySelector('.toolbar-time')!;
    let mismatches = 0;
    let publications = 0;
    let previousTick = -1;
    const intervals: number[] = [];
    const latencies: number[] = [];
    const start = performance.now();
    let last = start;
    let submitted = 0;
    let expected = '';
    let sent = 0;
    let firstTick = 0;
    let hidden = false;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    play.click();
    while (true) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const now = performance.now();
      intervals.push(now - last);
      last = now;
      hidden ||= document.hidden;
      const tick = Number(panel.dataset.tick);
      if (tick !== previousTick) {
        publications++;
        if (tick < previousTick || views.some(view => Number(view.dataset.tick) !== tick)
          || time.textContent !== 't = ' + (tick * 0.002).toFixed(3) + ' s') mismatches++;
        previousTick = tick;
      }
      if (expected && (lab ? lab.dataset.appliedTick !== expected : response.textContent?.includes('目标 ' + expected))) {
        latencies.push(now - submitted);
        expected = '';
      }
      if (sent < 12 && !expected && tick >= 500 + sent * 2500) {
        submitted = performance.now();
        if (lab && common) {
          expected = lab.dataset.appliedTick ?? 'initial';
          common.click();
        } else {
          const value = (sent % 2 ? 0.401 : 0.402) + offset;
          expected = value.toFixed(6);
          setValue.call(gate, String(value));
          gate.dispatchEvent(new Event('input', { bubbles: true }));
          gate.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        }
        sent++;
      }
      if (now - start >= 60000 && !firstTick) firstTick = tick;
      if (tick >= 30000 && now - start >= 60000) break;
      if (now - start > 65000 || (now - start > 500 && play.textContent !== '暂停')) {
        throw new Error('仿真中断 ' + tick + ' ' + document.querySelector('.control-error')?.textContent);
      }
    }
    play.click();
    return { intervals, latencies, hidden, elapsed: last - start, firstTick, mismatches, publications, views: views.length };
  }, offset);
  await page.getByText('已暂停', { exact: true }).waitFor();
  const panel = page.locator(compare ? '.compare-machine' : '.trend-panel').first();
  const tick = Number(await panel.getAttribute('data-tick'));
  const samples = Number(await panel.getAttribute('data-samples'));
  const events = compare ? Number(await panel.getAttribute('data-events'))
    : await panel.getByRole('combobox', { name: '事件游标' }).locator('option').count() - 1;
  if (compare) {
    const other = page.locator('.compare-machine').last();
    assert.equal(Number(await other.getAttribute('data-tick')), tick);
    assert.equal(Number(await other.getAttribute('data-samples')), samples);
    assert.equal(Number(await other.getAttribute('data-events')), events);
  }
  const summary = {
    offset, before, after: await resources(), views: result.views, publications: result.publications, mismatches: result.mismatches,
    elapsedMs: result.elapsed, tickAt60s: result.firstTick, tick, samples, events,
    frames: result.intervals.length, frameP95: p95(result.intervals), controls: result.latencies.length,
    controlP95: p95(result.latencies), hidden: result.hidden,
  };
  console.log(JSON.stringify(summary));
  assert.equal(result.hidden, false);
  assert.equal(result.mismatches, 0);
  assert.equal(result.views, compare ? 3 : 9);
  assert.equal(summary.before.workers, compare ? 2 : 1);
  assert.equal(summary.after.workers, summary.before.workers);
  assert.ok(tick >= 30000);
  assert.equal(samples, Math.floor(tick / 50) + 1);
  assert.equal(events, 12);
  assert.equal(summary.controls, 12);
  assert.ok(summary.frameP95 <= 33 && summary.controlP95 <= 150);
}

const channel = process.argv[2] === 'msedge' ? 'msedge' : 'chrome';
const compare = process.argv[3] === 'compare';
const count = process.argv[3] === '2' ? 2 : 1;
const server = spawn(process.execPath, ['scripts/serve-static.mjs', '--port', '0', '--root', 'dist']);
try {
  const [line] = await once(server.stdout, 'data');
  const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
  assert.ok(url);
  const browser = await chromium.launch({ channel, chromiumSandbox: true });
  try {
    console.log(JSON.stringify({ channel, version: browser.version(), count, os: release(), cpu: cpus()[0].model,
      cores: cpus().length, memoryGiB: totalmem() / 2 ** 30, assets: await readdir('dist/assets') }));
    const pages = await Promise.all(Array.from({ length: count }, () => browser.newPage({ viewport: { width: 1280, height: 720 } })));
    await Promise.all(pages.map(page => prepare(page, url)));
    await Promise.all(pages.map((page, i) => measure(page, i * 0.001)));
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
}
