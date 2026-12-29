# 11 Windows 环境方案

## P01-T01 核验结果

核验日期为 2026-12-16（Asia/Shanghai）。当前主机为 Windows x64 25H2，build 26200.6584，PowerShell 7.6.9。项目根目录与 SoftEnv 在同一 C 盘。P01-T01 核验时 Git 已可运行，项目目录随后在 P01-T02 初始化。

| 工具 | 实测版本 | 路径与结果 |
| --- | --- | --- |
| Node.js | 24.16.0 LTS（Krypton），x64 | `C:/Program Files/nodejs/node.exe`。版本、架构、Node 进程及回环 HTTP 服务通过 |
| npm / Corepack | 11.13.0 / 0.35.0 | `C:/Program Files/nodejs`。npm 缓存变量验证通过，直接使用已装 pnpm |
| pnpm | 12.15.0 | `C:/Code/SoftEnv/package-manager/pnpm/12.15.0/pnpm.cmd`。版本、配置和有效 store 路径通过 |
| Git | 2.54.0.windows.1 | `C:/Program Files/Git/cmd/git.exe` |
| Chrome | 159.0.8154.58 | `C:/Program Files/Google/Chrome/Application/chrome.exe`，Playwright `chrome` 渠道通过 |
| Edge | 159.0.4402.55 | `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`，Playwright `msedge` 渠道通过 |
| Python / .NET SDK | 3.14.5 / 9.0.310 | Phase 00 已盘点。Python 可用于独立数学复算 |
| curl / tar / winget | curl 与 tar 可用，winget 当前 PATH 未解析 | ZIP 验证和解压使用 PowerShell |

Playwright Core 1.66.0 临时包通过 npm 注册表 SHA-512 完整性校验。以两个已安装的渠道分别启动隔离的浏览器上下文，通过回环页面导航、按钮点击和 Dedicated Worker 往返测试，返回值均为 42。临时包和浏览器配置存放在 SoftEnv，测试后已清理。默认命令沙盒下浏览器 GPU 子进程启动异常且 npm registry 连接受限。经批准的命令环境完成了两项核验。此处结果覆盖浏览器通道及 Worker，项目 E2E、应用构建和完整离线冷启动各在 P01-T03、P01-T06 验收。参考 [Playwright 渠道](https://playwright.dev/docs/browsers) 和 [Playwright 1.66.0](https://github.com/microsoft/playwright/releases/tag/v1.66.0)。

## P01-T02 直接依赖基线

以下精确版本已检查 npm 公开元数据，并在 P01-T02 写入项目 manifest 和锁文件。已验证传递依赖安装、Windows 原生构建依赖及实际构建。Node 24.16.0 是本机实测兼容基线。若另行安排运行时升级，Node 24.24.0 LTS 含安全更新，可并行解压至 SoftEnv 后重新验证。参见 [Node.js 24.24.0 发布说明](https://nodejs.org/en/blog/release/v24.24.0)。

| 包 | 精确版本 | 核验要点 |
| --- | --- | --- |
| react / react-dom | 19.3.1 / 19.3.1 | react-dom peer 要求 React `^19.3.1` |
| vite / @vitejs/plugin-react | 8.4.4 / 6.3.1 | Node `^20.19.0 \|\| >=22.12.0`，插件 peer 要求 Vite `^8.0.0` |
| typescript | 6.0.3 | Node `>=14.17` |
| vitest | 4.1.7 | 保持已规划的 Vitest 4 系列。Node `^20.0.0 \|\| ^22.0.0 \|\| >=24.0.0`，接受 Vite 8 |
| @playwright/test | 1.66.0 | Node `>=20`，同版本的 Core 已实跑现有 Chrome、Edge |
| @types/react / @types/react-dom | 19.3.4 / 19.3.0 | React DOM 类型 peer 要求 `@types/react ^19.3.0` |
| @types/node | 24.12.4 | 类型保持 Node 24 系列，满足 Vite 与 Vitest 的 Node 类型 peer |

将 `packageManager` 固定为 `pnpm@12.15.0`。测试与应用依赖版本均已锁定。P01-T03 增加了测试运行配置和三个开发依赖。ECharts 由 P08-T01 引入。参考 [Vite 8](https://vite.dev/blog/announcing-vite8)、[Vite React 插件清单](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/package.json)、[TypeScript 6.0.3](https://github.com/microsoft/TypeScript/releases/tag/v6.0.3)、[Vitest 4.1.7](https://github.com/vitest-dev/vitest/releases/tag/v4.1.7)。

## P01-T02 安装与验收

2026-12-16 使用 Windows x64、Node 24.16.0 LTS 和 pnpm 12.15.0 完成以下验证。

| 验收项 | 结果 |
| --- | --- |
| Git 初始化 | 本地空仓库的初始分支为 `main` |
| 依赖解析与安装 | `pnpm install --lockfile-only` 生成锁文件，随后 `pnpm install --frozen-lockfile` 通过。安装 58 个包，含 Rolldown Windows x64 MSVC 原生绑定 |
| 目录 | 硬链接从 SoftEnv 中的 `pnpm-store/v11` 指向项目内的 `node_modules/.pnpm`。项目配置启用严格 peer 检查 |
| 干净离线重装 | 在 SoftEnv 下含空格的独立临时目录运行 `pnpm install --offline --frozen-lockfile`。复用 58 个缓存包，下载 0 个，构建通过，锁文件 SHA-256 一致 |
| 类型与构建 | `pnpm run typecheck`、`pnpm run build` 和离线重装后的构建均通过，生成 `dist/index.html` 与本地资源 |
| 浏览器入口 | Playwright 实测 Chrome 开发入口及 Edge 生产构建预览，均返回 HTTP 200，渲染项目标题并从回环加载资源，无页面 JavaScript 异常 |

默认命令沙盒内的干净离线重装在打开 pnpm store 操作锁时返回 `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`。经批准在沙盒外复测通过。浏览器同样使用经批准的命令环境，相关临时目录已清理。项目测试配置及常规端到端门禁由 P01-T03 建立。

## P01-T03 代码检查依赖

`eslint@10.17.0`、`@eslint/js@10.0.1` 和 `typescript-eslint@8.76.0` 已加入锁文件。已核对 Node 24、ESLint 10 和 TypeScript 6.0.3 的版本范围，并通过冻结安装、lint 和类型检查。参考 [ESLint 运行要求](https://eslint.org/docs/latest/use/getting-started#prerequisites) 和 [typescript-eslint 兼容范围](https://typescripteslint.com/users/dependency-versions/)。

## P08-T01 趋势依赖

锁定 ECharts 6.1.0、zrender 6.1.0 与 tslib 2.3.0。依赖安装使用 SoftEnv 缓存，`pnpm.cmd install --offline --frozen-lockfile --ignore-scripts` 通过。生产构建仅在展开趋势时加载 Canvas 折线模块，压缩后约 163 kB。参考 [ECharts 6.1.0](https://github.com/apache/echarts/releases/tag/6.1.0) 和 [按需导入](https://echarts.apache.org/handbook/en/basics/import/)。

## 目录及生效范围

| 用途 | 目录 | 结果 |
| --- | --- | --- |
| 项目级链接、虚拟 store 与编译缓存 | `C:/Code/GeneratorInteractiveSimulationLab/node_modules`，虚拟 store 为子目录 `.pnpm` | 按 Phase 00 方案作为 P01-T02 布局。同盘链接，项目包按标准 Node 模块解析。由忽略规则排除 |
| pnpm 内容 store | `C:/Code/SoftEnv/cache/gis-lab/pnpm-store` | 本机 pnpm 12.15.0 报告实际 store 为其 `v11` 子目录 |
| pnpm 元数据缓存与状态 | `C:/Code/SoftEnv/cache/gis-lab/pnpm-cache`、`pnpm-state` | `pnpm.cmd config get` 实测读取 |
| npm 缓存 | `C:/Code/SoftEnv/cache/gis-lab/npm-cache` | `npm.cmd config get cache` 实测读取 |
| Playwright 浏览器缓存 | `C:/Code/SoftEnv/cache/gis-lab/playwright` | 已有 Chrome 和 Edge 足够完成冒烟。后续按测试目标按需下载独立 Chromium |
| pnpm 配置、全局目录 | `C:/Code/SoftEnv/metadata/gis-lab/pnpm` | 由 `PNPM_CONFIG_HOME` 与 `PNPM_HOME` 限定 |
| 安装暂存与自动化临时配置 | `C:/Code/SoftEnv/temp/gis-lab` | 自动化验证已实测使用该目录 |

pnpm 12 使用 `PNPM_CONFIG_STORE_DIR`、`PNPM_CONFIG_CACHE_DIR`、`PNPM_CONFIG_STATE_DIR`。npm 单独使用 `NPM_CONFIG_CACHE`。默认 npm 缓存在用户目录，因此后续安装命令应在完成下列进程级配置的终端执行。参考 [pnpm 环境变量](https://pnpm.io/configuring) 和 [pnpm store](https://pnpm.io/13.x/settings/store)。

## 后续使用的 PowerShell 命令

在新会话准备路径。环境变量由当前进程及子进程继承。

```powershell
$gisRoot = 'C:/Code/SoftEnv'
$gisTemp = "$gisRoot/temp/gis-lab"
$gisCache = "$gisRoot/cache/gis-lab"
$gisMeta = "$gisRoot/metadata/gis-lab"
$dirs = @($gisTemp, "$gisCache/npm-cache", "$gisCache/pnpm-store",
  "$gisCache/pnpm-cache", "$gisCache/pnpm-state", "$gisCache/playwright",
  "$gisMeta/pnpm")
New-Item -ItemType Directory -Force -Path $dirs | Out-Null
$env:NPM_CONFIG_CACHE = "$gisCache/npm-cache"
$env:PNPM_CONFIG_STORE_DIR = "$gisCache/pnpm-store"
$env:PNPM_CONFIG_CACHE_DIR = "$gisCache/pnpm-cache"
$env:PNPM_CONFIG_STATE_DIR = "$gisCache/pnpm-state"
$env:PNPM_CONFIG_HOME = "$gisMeta/pnpm"
$env:PNPM_HOME = $env:PNPM_CONFIG_HOME
$env:PLAYWRIGHT_BROWSERS_PATH = "$gisCache/playwright"
$env:TEMP = $gisTemp
$env:TMP = $gisTemp

node --version
pnpm.cmd --version
pnpm.cmd config get store-dir
pnpm.cmd config get cache-dir
pnpm.cmd config get state-dir
pnpm.cmd store path
npm.cmd config get cache
```

现有 Node 和 pnpm 已定位到 PATH。下面两段供新机或另行授权的版本部署使用。

```powershell
# 可选：并行部署 Node 24 LTS 的经确认补丁版本
$gisNodeVer = '24.24.0'
$gisNodeRoot = "$gisRoot/runtime/node"
$gisNodeTarget = "$gisNodeRoot/v$gisNodeVer"
$gisNodeStaging = "$gisTemp/node-v$gisNodeVer-win-x64"
$gisArchiveName = "node-v$gisNodeVer-win-x64.zip"
$gisDist = "https://nodejs.org/dist/v$gisNodeVer"
if ((Test-Path -LiteralPath $gisNodeTarget) -or (Test-Path -LiteralPath $gisNodeStaging)) {
  throw '目标或暂存版本目录已存在，请先核验'
}
Invoke-WebRequest "$gisDist/$gisArchiveName" -OutFile "$gisTemp/$gisArchiveName"
Invoke-WebRequest "$gisDist/SHASUMS256.txt" -OutFile "$gisTemp/SHASUMS256.txt"
$gisHashLine = Get-Content -LiteralPath "$gisTemp/SHASUMS256.txt" |
  Where-Object { ($_ -split '\s+')[-1] -eq $gisArchiveName } | Select-Object -First 1
if (!$gisHashLine) { throw '找不到发布校验和' }
$gisExpected = ($gisHashLine -split '\s+')[0]
if ((Get-FileHash -LiteralPath "$gisTemp/$gisArchiveName" -Algorithm SHA256).Hash -ne $gisExpected) {
  throw 'Node ZIP SHA-256 校验失败'
}
Expand-Archive -LiteralPath "$gisTemp/$gisArchiveName" -DestinationPath $gisTemp
New-Item -ItemType Directory -Force -Path $gisNodeRoot | Out-Null
Move-Item -LiteralPath $gisNodeStaging -Destination $gisNodeTarget
$env:Path = "$gisNodeTarget;$env:Path"
node --version
```

```powershell
# 版本目录未就绪时才用 npm 引导 pnpm
$gisPnpmVer = '12.15.0'
$gisPnpmBin = "$gisRoot/package-manager/pnpm/$gisPnpmVer"
if (!(Test-Path -LiteralPath "$gisPnpmBin/pnpm.cmd")) {
  if (Test-Path -LiteralPath $gisPnpmBin) { throw '版本目录已存在，请先检查安装完整性' }
  npm.cmd install --global --prefix "$gisPnpmBin" --cache "$gisCache/npm-cache" "pnpm@$gisPnpmVer"
  if ($LASTEXITCODE -ne 0) { throw 'pnpm 安装失败' }
}
$env:Path = "$gisPnpmBin;$env:Path"
pnpm.cmd --version
```

对已有锁文件使用冻结安装。Playwright 默认通过本机 Chrome 和 Edge 运行生产构建的回环测试。P01-T06 已交付独立的 Node 静态服务入口。

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd test:e2e
pnpm.cmd build
# 在需要独立 Chromium 时运行
# pnpm.cmd exec playwright install chromium
node ./scripts/serve-static.mjs --host 127.0.0.1 --port 4173 --root dist
```

浏览器打开 `http://127.0.0.1:4173/`。离线运行依靠预构建产物、自带本地资源和回环静态服务。离线开发安装另需预热同平台的内容 store，使用 `pnpm.cmd install --offline --frozen-lockfile` 验证。首次联网装包会写 SoftEnv、工作区依赖目录和锁文件。关闭 PowerShell 会话后进程级配置自然失效。参考 [pnpm install](https://pnpm.io/13.x/cli/install)。

## P01-T06 本机独立发布

在 Windows 上保留完整 `dist/`、`scripts/serve-static.mjs` 及 README 即可复制到独立目录运行。运行机器需已有 Node.js 24.x 和 Chrome 或 Edge，使用 PowerShell 从该目录启动服务。构建目录支持绝对路径和相对路径，路径包含空格时，用引号包裹 `--root` 的值。

- 默认端口为 4173，地址固定为 `127.0.0.1`，占用时服务退出并提示。测试专用的显式 `--port 0` 由系统分配空闲端口，日常运行使用固定 origin。
- `pnpm.cmd test:e2e` 先执行生产构建，并通过 4174 启动测试服务。独立产物测试在当前 SoftEnv 会话的临时目录内复制产物，测试结束清理其临时目录。
- 2026-12-19 已在 SoftEnv 含空格的新目录上验证冻结离线安装，复用 148 个缓存包，下载 0 个，构建通过，锁文件及全部 3 个产物文件 SHA-256 与源码工作区一致。
- Chrome 和 Edge 均完成独立产物的冷启动与回环路径检查。验收条件与命令见 [P01-T06 测试记录](10-TEST_PLAN.md#p01-t06-回环服务与基础离线验收)。

## P11-T03 Windows 离线发行

版本 0.1.0，运行端使用 Windows x64、Node 24.x 和 Chrome 或 Edge。交付文件为 `GIS-Lab-0.1.0-windows-x64.zip`。解压后的 `GIS Lab` 目录含 `dist/`、`scripts/serve-static.mjs`、`README.md` 和 `SHA256SUMS.txt`。启动命令见包内 README。开发端使用已预热的 SoftEnv 缓存，按本页的环境变量设置执行。

```powershell
pnpm.cmd install --offline --frozen-lockfile
pnpm.cmd build
./scripts/package-release.ps1 -OutputDirectory 'C:/Code/SoftEnv/releases'
```

打包脚本从现有构建复制入口与全部资源，写入版本说明和十项 SHA-256 校验值。输出目录已有同名包时停止。复建时使用新目录，逐文件核对内容。ZIP 容器时间戳可能随构建变化。

在新的含空格目录中解压，按包内说明核验校验清单。用源码项目中的 Playwright 验证实际解压目录。以下路径为示例，`GIS_RELEASE_DIR` 指向解压后的 GIS Lab 根目录。

```powershell
$env:GIS_RELEASE_DIR = 'C:/Code/SoftEnv/temp/gis-lab/独立运行/GIS Lab'
pnpm.cmd test:e2e tests/e2e/offline-release.spec.ts --workers=2 --output "$gisTemp/p11-t03-package"
Remove-Item Env:GIS_RELEASE_DIR
```

设定此变量后，测试服务直接从解压目录启动。默认测试仍从工作区构建并监听 127.0.0.1:4174。发行验证记录见 [P11-T03 验收](10-TEST_PLAN.md#p11-t03-windows-兼容和离线发行包)。

