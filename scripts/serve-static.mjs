import console from 'node:console';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

const host = '127.0.0.1';
const defaultPort = 4173;
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

function isInside(root, file) {
  const path = relative(root, file);
  return path !== '' && path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

function requestPath(url) {
  // Keep the original request target so dot segments cannot be normalized away.
  const encodedPath = url.split('?')[0];
  if (!encodedPath.startsWith('/') || encodedPath.startsWith('//')) return null;
  let pathname;
  try {
    pathname = decodeURIComponent(encodedPath);
  } catch {
    return null;
  }
  if (pathname === '/') return 'index.html';

  const segments = pathname.slice(1).split('/');
  for (const segment of segments) {
    // Windows also treats trailing dots/spaces, device names and ADS specially.
    if (
      !segment || segment.startsWith('.') || /[. ]$/.test(segment) ||
      /[\\:<>"|?*]/.test(segment) ||
      /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(segment) ||
      [...segment].some(character => character.charCodeAt(0) < 32)
    ) return null;
  }
  return segments.join(sep);
}

async function findFile(root, path) {
  const candidate = resolve(root, path);
  if (!isInside(root, candidate)) return null;
  const file = await realpath(candidate);
  if (!isInside(root, file)) return null;
  return (await stat(file)).isFile() ? file : null;
}

function send(request, response, status, contentType, body, headers = {}) {
  response.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}

function sendError(request, response, status, message, headers) {
  send(request, response, status, 'text/plain; charset=utf-8', message, headers);
}

function staticServer(root) {
  const server = createServer(async (request, response) => {
    const port = server.address().port;
    if (request.headers.host !== `${host}:${port}` && !(port === 80 && request.headers.host === host)) {
      sendError(request, response, 403, '请通过服务启动时显示的本机地址访问。');
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendError(request, response, 405, '仅支持 GET 和 HEAD。', { Allow: 'GET, HEAD' });
      return;
    }
    const path = requestPath(request.url ?? '');
    if (path === null) {
      sendError(request, response, 400, '无效的静态文件路径。');
      return;
    }
    try {
      const file = await findFile(root, path);
      if (!file) {
        sendError(request, response, 404, '静态文件不存在。');
        return;
      }
      const contentType = mimeTypes[extname(file).toLowerCase()] ?? 'application/octet-stream';
      send(request, response, 200, contentType, await readFile(file));
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        sendError(request, response, 404, '静态文件不存在。');
      } else {
        console.error('静态文件读取失败：', error.message);
        sendError(request, response, 500, '静态文件读取失败。');
      }
    }
  });
  return server;
}

async function main() {
  const { values } = parseArgs({
    options: {
      host: { type: 'string', default: host },
      port: { type: 'string', default: String(defaultPort) },
      root: { type: 'string', default: 'dist' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log('用法：node scripts/serve-static.mjs [--host 127.0.0.1] [--port 4173] [--root dist]');
    return;
  }
  if (values.host !== host) throw new Error('仅允许监听 127.0.0.1。');
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('端口必须为 0～65535 的整数，0 仅用于临时测试。');
  }

  const rootPath = resolve(values.root);
  let root;
  try {
    root = await realpath(rootPath);
    if (!(await stat(root)).isDirectory()) throw new Error('构建路径不是目录');
    const index = await findFile(root, 'index.html');
    if (!index) {
      throw new Error('缺少 index.html');
    }
    const html = await readFile(index, 'utf8');
    // Vite emits root-relative script and stylesheet references in the entry HTML.
    for (const [, url] of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*["'](\/[^"']+)["']/gi)) {
      const path = requestPath(url);
      if (!path || !(await findFile(root, path))) throw new Error(`缺少或无效的入口资源 ${url}`);
    }
  } catch (error) {
    throw new Error(`构建入口不可用：${rootPath}。${error.message}。请先执行 pnpm.cmd build，或确认 --root 指向完整的构建产物目录。`, { cause: error });
  }

  const server = staticServer(root);
  server.once('error', error => {
    process.exitCode = 1;
    if (error.code === 'EADDRINUSE') {
      console.error(`端口 ${port} 已被占用。请关闭占用该端口的服务，或通过 --port 选择其它端口（地址变更后浏览器 origin 也会变更）。`);
    } else if (error.code === 'EACCES') {
      console.error(`端口 ${port} 无法监听。请确认系统端口限制，或通过 --port 选择其它端口。`);
    } else {
      console.error(`回环服务启动失败：${error.message}`);
    }
  });
  server.listen(port, host, () => {
    console.log(`GIS Lab: http://${host}:${server.address().port}/`);
    console.log(`静态目录：${root}`);
    console.log('按 Ctrl+C 停止服务。');
  });
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
