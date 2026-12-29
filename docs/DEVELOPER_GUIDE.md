# GIS Lab 0.1.0 开发者指南

## Windows 开发环境

使用 Windows x64、Node 24.16.0、pnpm 12.15.0 和本机 Chrome、Edge。按[环境方案](11-ENVIRONMENT_SETUP.md)设置当前 PowerShell 会话中的 SoftEnv 路径。项目依赖保存在源码目录的 `node_modules`，缓存、工具和临时目录位于 `C:/Code/SoftEnv`。使用已预热的同平台缓存时可离线安装。

```powershell
pnpm.cmd install --offline --frozen-lockfile
pnpm.cmd dev
```

首次安装且允许联网时用 `pnpm.cmd install --frozen-lockfile`。开发服务地址见终端。构建和回归从源码根目录执行。

```powershell
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd build
pnpm.cmd test:e2e --workers=2 --output "$gisTemp/gis-e2e"
```

端到端测试默认构建并启动 127.0.0.1:4174 的生产服务。该端口应空闲。运行端使用 4173。独立测试目录通过 `GIS_RELEASE_DIR` 指向解压后的 GIS Lab 目录，详细命令见[离线发行](11-ENVIRONMENT_SETUP.md#p11-t03-windows-离线发行)。

## 从界面追踪到模型

| 入口 | 职责 |
| --- | --- |
| [路由](../src/app/routes.ts) · [实验壳](../src/labs/LabLayout.tsx) | 哈希入口和工况页面 |
| [预设和引导](../src/presets/experiments/index.ts) | 预设 ID、模型版本、输入及课堂步骤 |
| [状态桥](../src/application/simBridge.ts) · [快照仓库](../src/application/snapshotStore.ts) | Worker 生命周期、命令和只读快照 |
| [模型注册表](../src/sim/worker/registry.ts) · [消息处理](../src/sim/worker/runtime.ts) | 按模型 ID 和版本创建运行上下文，发布命令结果与历史增量 |
| [仿真引擎](../src/sim/core/engine.ts) · [积分器](../src/sim/core/integrator.ts) | 固定步、RK4 子阶段、事件切分、诊断及回滚 |
| [历史](../src/sim/core/history.ts) · [重放](../src/sim/core/replay.ts) | 10 Hz 采样、事件前后帧、重放校验 |
| [实验记录](../src/data/experimentRecord.ts) · [导出与校验](../src/data/exportExperiment.ts) | 记录版本、单位、输入、质量标记和导入检查 |

以水力台为例，导叶目标变化通过 `schedule` 发给 Worker。引擎以 `targetTick` 和 `seq` 排序，在边界校验输入并重算代数量。提交成功后，历史记录 `appliedTick` 和前后帧。若积分或求解失败，保留最后有效帧及诊断。前端用 `runId`、`generation` 和发布序号过滤旧消息。复位后要重新取得首帧。

双机实验由 [CompareSession](../src/application/compareSession.ts) 管理两个独立 Worker。共享时钟派发限长步进，等待两侧确认后才显示同一时刻的功率差。单侧复位只清理对应历史。

## 扩展一个实验

1. 先查[物理模型](04-PHYSICAL_MODELS.md)、[参数字典](05-PARAMETER_DICTIONARY.md)和[联动关系](06-PARAMETER_RELATIONSHIPS.md)。明确基准、单位、方向、适用域与解析基准。重大模型、架构、依赖或精度变更按[开发规范](../AGENTS.md)记录并取得确认。
2. 在[参数契约](../src/sim/contracts/parameters.ts)中区分复位输入、步进输入和只读量。沿用[标幺换算](../src/sim/math/perUnit.ts)及[复数工具](../src/sim/math/complex.ts)。电压相量是相 RMS，线电压与瞬时量需要明确换算。
3. 实现 [ModelDescriptor](../src/sim/contracts/model.ts) 的初始化、求值、事件和观测回调。声明完整通道、能力和版本。状态由引擎持有，回调保持纯函数。每个 RK4 子阶段须按候选状态求解，限位应有可复验的定位和失败路径。
4. 注册模型并添加预设与引导。复用公共工具栏、参数输入和图表。新页面从只读快照取值，切换场景时终止旧 Worker。若改变记录结构，先验证旧版兼容策略和导入拒绝路径。
5. 用[独立解析夹具](../tests/fixtures/acceptance.ts)核对基准，补充边界、守恒、双步长、事件顺序及复位测试。验证 UI 的键盘焦点、同帧读数、减弱动画、记录恢复与离线资源。更新[验收台账](10-TEST_PLAN.md)和[开发进度](12-DEVELOPMENT_PROGRESS.md)。

风电扩展使用[端口契约](../src/sim/contracts/ports.ts)和[坐标变换](../src/models/wind/contracts.ts)。相 RMS 先转换为瞬时 ABC，再转换为功率不变 dq0。DFIG 测试桩仅通过[独立测试注册表](../src/labs/wind/registry.ts)装配。实际风轮、机电模型与控制器的后续工作见[扩展方案](15-DFIG_EXTENSION_PLAN.md)。

## 复验与发行

```powershell
pnpm.cmd exec vitest run tests/integration/model-acceptance.test.ts tests/integration/closed-loop.test.ts tests/integration/water-column.test.ts tests/unit/rk4.test.ts --reporter=verbose
pnpm.cmd exec vitest run tests/integration/performance.test.ts --reporter=verbose
pnpm.cmd exec vitest run tests/unit/port-contract.test.ts tests/integration/dfig-contract.test.ts
```

性能测试单独运行，避免与回归争用资源。每个浏览器分别执行单页、双页和双机对比，记录首个 60 s 显示 tick、达到 30000 tick 的耗时、帧间隔与提交响应 p95。

```powershell
foreach ($channel in 'chrome', 'msedge') {
    foreach ($mode in '1', '2', 'compare') {
        node tests/e2e/experiment-performance.ts $channel $mode
        if ($LASTEXITCODE -ne 0) { throw '性能验收失败' }
    }
}
```

构建后用 [打包脚本](../scripts/package-release.ps1) 在新的输出目录生成 Windows ZIP。核对锁文件、静态文件和包内 SHA-256 清单，再运行[离线测试](../tests/e2e/offline-release.spec.ts)。发行哈希、验收矩阵和限制见[交付索引](DELIVERY.md)。
