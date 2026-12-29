# 发电机原理交互式仿真实验室

Generator Interactive Simulation Lab（GIS Lab）以可验证的物理模型、交互动画和实验任务讲解发电机原理。首期聚焦水轮驱动、同步发电和三相负载。

**0.1.0 · Windows x64**　Phase 00 至 Phase 11 的 61 项任务已完成。水轮、同步、鼠笼异步机和双机对比实验可运行。风电页展示风轮、DFIG 和 PMSG 接口方案。已验收的范围和待复验事项见[交付索引](docs/DELIVERY.md)。

[用户指南](docs/USER_GUIDE.md) · [开发者指南](docs/DEVELOPER_GUIDE.md) · [验收矩阵与版本](docs/DELIVERY.md)

## Windows 离线运行

在已安装 Node.js 24.x 和 Chrome 或 Edge 的 Windows 机器上，解压 `GIS-Lab-0.1.0-windows-x64.zip`，按包内 README 校验文件并启动。打包与复验见 [Windows 环境方案](docs/11-ENVIRONMENT_SETUP.md#p11-t03-windows-离线发行)。

```text
GIS Lab/
  dist/
    index.html
    assets/
  scripts/
    serve-static.mjs
  README.md
  SHA256SUMS.txt
```

在包含 `dist` 与 `scripts` 的目录打开 PowerShell，执行以下命令。完整路径允许包含空格。

```powershell
node .\scripts\serve-static.mjs --host 127.0.0.1 --port 4173 --root dist
```

浏览器打开 [实验室首页](http://127.0.0.1:4173/) 或直接打开 [水轮发电机](http://127.0.0.1:4173/#/hydro)。离线运行只需要上面的本地文件及 Node，按 Ctrl+C 结束服务。

服务固定监听 `127.0.0.1`。若 4173 已被占用，结束自己的占用进程后重试，或使用 `--port 4176` 等可用端口，并按终端显示的地址访问。切换端口会改变浏览器 origin，后续实验记录也会使用对应的独立存储。

## 开发与验证

按 [Windows 环境方案](docs/11-ENVIRONMENT_SETUP.md) 设置 SoftEnv 缓存后，在源码根目录执行以下命令。开发服务地址以终端输出为准。

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd dev
```

运行 `pnpm.cmd build` 完成类型检查并生成 `dist/`。可按上述离线命令运行，也可使用 `pnpm.cmd preview` 预览。缓存已预热时，使用 `pnpm.cmd install --offline --frozen-lockfile` 离线安装开发依赖。

```powershell
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd test:e2e --workers=2 --output "$gisTemp/gis-e2e"
```

端到端测试使用本机 Chrome 和 Edge，先构建当前源码，再自动启动 `127.0.0.1:4174` 的独立生产测试服务，并校验单独复制的离线产物。`pnpm.cmd test` 在 Node 中运行单元测试及模型引擎集成测试。运行详情见 [测试计划](docs/10-TEST_PLAN.md#p11-t04-用户及开发文档与最终交付)。

| 文档 | 内容 |
| --- | --- |
| [00 项目概览](docs/00-PROJECT_OVERVIEW.md) · [01 需求](docs/01-REQUIREMENTS.md) | 目标用户、优先级、MVP |
| [02 技术选型](docs/02-TECH_STACK.md) · [03 系统架构](docs/03-SYSTEM_ARCHITECTURE.md) | 技术取舍、接口、引擎 |
| [04 物理模型](docs/04-PHYSICAL_MODELS.md) · [05 参数字典](docs/05-PARAMETER_DICTIONARY.md) · [06 参数关系](docs/06-PARAMETER_RELATIONSHIPS.md) | 公式、单位、工况、耦合 |
| [07 UI/UX](docs/07-UI_UX_DESIGN.md) | 页面草图、实验交互、动画 |
| [08 开发执行方案](docs/08-IMPLEMENTATION_PLAN.md) · [09 任务清单](docs/09-TASK_LIST.md) | 里程碑、完整依赖、逐项验收 |
| [10 测试](docs/10-TEST_PLAN.md) · [11 环境](docs/11-ENVIRONMENT_SETUP.md) | 验证基准和 Windows 环境 |
| [12 进度](docs/12-DEVELOPMENT_PROGRESS.md) · [13 决策](docs/13-DECISION_LOG.md) · [14 已知问题](docs/14-KNOWN_ISSUES.md) | 跨会话状态及变更依据 |
| [15 DFIG 扩展](docs/15-DFIG_EXTENSION_PLAN.md) · [16 变更记录](docs/16-CHANGELOG.md) · [代理规范](AGENTS.md) | 扩展契约和开发规则 |

[原始需求](提示词.md)保留在项目根目录。
