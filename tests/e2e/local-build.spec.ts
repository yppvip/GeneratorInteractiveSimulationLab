import { expect, test } from '@playwright/test';
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { request, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';

test.use({ serviceWorkers: 'block' });

let releaseDirectory: string;
let server: ChildProcessWithoutNullStreams;
let serverURL: string;

function waitForServer(child: ChildProcessWithoutNullStreams): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`回环服务启动超时：${output}`)), 10000);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
      const url = output.match(/GIS Lab: (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1];
      if (url) {
        clearTimeout(timeout);
        resolve(url);
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { output += chunk; });
    child.once('error', error => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', code => {
      clearTimeout(timeout);
      reject(new Error(`回环服务退出（${code}）：${output}`));
    });
  });
}

test.beforeAll(async () => {
  const temporaryRoot = await realpath(tmpdir());
  releaseDirectory = await mkdtemp(join(temporaryRoot, 'GIS Lab 本地验收 '));
  expect(dirname(releaseDirectory)).toBe(temporaryRoot);
  await cp(resolve('dist'), join(releaseDirectory, 'dist'), { recursive: true });
  await mkdir(join(releaseDirectory, 'scripts'));
  await cp(resolve('scripts/serve-static.mjs'), join(releaseDirectory, 'scripts/serve-static.mjs'));

  // The separate directory contains only the distribution and a path-validation fixture.
  const privateDirectory = join(releaseDirectory, 'private');
  await mkdir(privateDirectory);
  await writeFile(join(privateDirectory, 'sentinel.txt'), 'outside dist');
  await symlink(privateDirectory, join(releaseDirectory, 'dist', 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  await writeFile(join(releaseDirectory, 'dist', 'assets', '样例 文件.json'), '{"local":true}');

  server = spawn(process.execPath, ['scripts/serve-static.mjs', '--port', '0'], {
    cwd: releaseDirectory,
    windowsHide: true,
  });
  serverURL = await waitForServer(server);
});

test.afterAll(async () => {
  try {
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
  } finally {
    if (releaseDirectory) {
      // Remove only the directory returned by mkdtemp in this worker.
      const temporaryRoot = await realpath(tmpdir());
      if (dirname(releaseDirectory) === temporaryRoot) {
        await rm(releaseDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
    }
  }
});

function rawRequest(path: string, method = 'GET', host?: string) {
  return new Promise<{ status: number | undefined; headers: IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const url = new URL(serverURL);
    const req = request({
      hostname: url.hostname,
      port: url.port,
      path,
      method,
      headers: host ? { Host: host } : {},
    }, response => {
      let body = '';
      response.setEncoding('utf8').on('data', (chunk: string) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
      response.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

test('静态服务只监听回环并正确返回文件类型与 HEAD', async () => {
  const url = new URL(serverURL);
  expect(url.hostname).toBe('127.0.0.1');
  if (process.platform === 'win32') {
    const result = spawnSync('netstat.exe', ['-ano'], { encoding: 'utf8', windowsHide: true });
    expect(result.status).toBe(0);
    const addresses = result.stdout.split(/\r?\n/)
      .map(line => line.trim().split(/\s+/))
      .filter(parts => parts[0] === 'TCP' && parts.at(-1) === String(server.pid) && parts[1].endsWith(`:${url.port}`))
      .map(parts => parts[1]);
    expect([...new Set(addresses)]).toEqual([`127.0.0.1:${url.port}`]);
  }

  const entry = await rawRequest('/?local=1');
  expect(entry.status).toBe(200);
  expect(entry.headers['content-type']).toBe('text/html; charset=utf-8');
  expect(entry.headers['cache-control']).toBe('no-store');
  expect(entry.headers['x-content-type-options']).toBe('nosniff');
  expect(entry.body).toContain('id="root"');
  const head = await rawRequest('/', 'HEAD');
  expect(head.status).toBe(200);
  expect(head.headers['content-length']).toBe(entry.headers['content-length']);
  expect(head.body).toBe('');

  const data = await rawRequest('/assets/' + encodeURIComponent('样例 文件.json'));
  expect(data.status).toBe(200);
  expect(data.headers['content-type']).toBe('application/json; charset=utf-8');
  expect(data.body).toBe('{"local":true}');
  const missing = await rawRequest('/assets/missing.js');
  expect(missing.status).toBe(404);
  expect(missing.headers['content-type']).toBe('text/plain; charset=utf-8');
});

test('拒绝路径越界、Windows 特殊路径、错误主机与不支持的方法', async () => {
  for (const path of [
    '/../private/sentinel.txt',
    '/%2e%2e/private/sentinel.txt',
    '/assets/..%2f..%2fprivate/sentinel.txt',
    '/..%5cprivate%5csentinel.txt',
    '/C%3a/Windows/system.ini',
    '/index.html%3a%3a%24DATA',
    '/assets/NUL.txt',
    '/../index.html',
    '/%00',
    '/%zz',
    '//private/sentinel.txt',
    '/index.html.',
  ]) {
    const response = await rawRequest(path);
    expect(response.status, path).toBe(400);
    expect(response.body).not.toContain('outside dist');
  }
  expect((await rawRequest('/escape/sentinel.txt')).status).toBe(404);
  expect((await rawRequest('/scripts/serve-static.mjs')).status).toBe(404);
  expect((await rawRequest('/', 'GET', 'example.invalid')).status).toBe(403);
  const post = await rawRequest('/', 'POST');
  expect(post.status).toBe(405);
  expect(post.headers.allow).toBe('GET, HEAD');
});

test('启动自检、端口占用及监听参数给出可行动提示', async () => {
  const incomplete = join(releaseDirectory, 'incomplete');
  await mkdir(incomplete);
  await writeFile(join(incomplete, 'index.html'), '<script type="module" src="/assets/missing.js"></script>');
  const port = new URL(serverURL).port;
  const cases = [
    { args: ['--root', 'missing'], message: '请先执行 pnpm.cmd build' },
    { args: ['--root', 'incomplete'], message: 'assets' },
    { args: ['--host', '0.0.0.0'], message: '仅允许监听 127.0.0.1' },
    { args: ['--port', '65536'], message: '端口必须为' },
    { args: ['--port', port], message: '已被占用' },
  ];
  for (const { args, message } of cases) {
    const result = spawnSync(process.execPath, ['scripts/serve-static.mjs', ...args], {
      cwd: releaseDirectory,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 10000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
  }
});

test('阻断外网后冷启动独立构建、打开深链接并操作公共控件', async ({ page, context }) => {
  const origin = new URL(serverURL).origin;
  const externalRequests: string[] = [];
  const pageErrors: string[] = [];
  const loadedAssets: { type: string; contentType: string; status: number }[] = [];
  await context.route('**/*', route => {
    const url = route.request().url();
    if (new URL(url).origin === origin) return route.continue();
    externalRequests.push(url);
    return route.abort('internetdisconnected');
  });
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('response', response => {
    const type = response.request().resourceType();
    if (type === 'script' || type === 'stylesheet') {
      loadedAssets.push({
        type, contentType: response.headers()['content-type'], status: response.status(),
      });
    }
  });

  expect((await page.goto(serverURL + '#/hydro'))?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: '水轮发电机', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: '返回首页' }).click();
  await expect(page.getByRole('heading', { name: '发电机原理交互式仿真实验室', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '实验室导航' }).getByRole('link')).toHaveCount(5);
  expect(loadedAssets.some(asset => asset.type === 'script' && asset.status === 200 && asset.contentType.startsWith('text/javascript'))).toBe(true);
  expect(loadedAssets.some(asset => asset.type === 'stylesheet' && asset.status === 200 && asset.contentType.startsWith('text/css'))).toBe(true);

  for (const [id, title] of [
    ['sync', '同步发电机'],
    ['induction', '异步发电机'],
    ['compare', '发电机对比'],
    ['wind', '风力发电'],
    ['hydro', '水轮发电机'],
  ]) {
    await page.goto(serverURL + '#/' + id);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    expect((await page.reload())?.status()).toBe(200);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  }

  const head = page.getByRole('spinbutton', { name: '净水头' });
  await head.fill('42.5');
  await head.press('Enter');
  await expect(page.getByText('42.500')).toBeVisible();
  const toolbar = page.getByRole('group', { name: '仿真工具栏' });
  await toolbar.getByRole('button', { name: '播放' }).click();
  await expect(toolbar.getByRole('status')).toHaveText('运行中');
  await toolbar.getByRole('button', { name: '暂停' }).click();
  await expect(toolbar.getByRole('status')).toHaveText('已暂停');
  const paused = Number((await toolbar.locator('.toolbar-time').innerText()).split(' ')[2]);
  await toolbar.getByRole('button', { name: '单步' }).click();
  await expect(toolbar.getByText(`t = ${(paused + 0.002).toFixed(3)} s`)).toBeVisible();
  await toolbar.getByRole('button', { name: '复位' }).click();
  await expect(head).toHaveValue('45');
  await expect(toolbar.getByText('t = 0.000 s')).toBeVisible();
  await page.getByRole('link', { name: '同步发电机' }).click();
  await expect(page.getByText('6300.000')).toBeVisible();
  await page.getByRole('button', { name: '恒速带载' }).click();
  await page.getByRole('combobox', { name: '负载类型' }).selectOption('RC');
  await expect(page.getByText('-1.225340')).toBeVisible();
  await expect(page.getByText('电流超前')).toBeVisible();
  await expect(page.getByRole('figure', { name: '三相电流波形' })).toBeVisible();
  await page.getByRole('button', { name: '动态', exact: true }).click();
  await page.getByRole('button', { name: '实时趋势与因果' }).click();
  await expect(page.getByRole('region', { name: '实时趋势', exact: true }).locator('canvas')).toBeVisible();
  await page.getByRole('link', { name: '返回首页' }).click();
  await expect(page.getByRole('heading', { name: '实验室导航' })).toBeVisible();
  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});
