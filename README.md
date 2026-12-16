# 发电机原理交互式仿真实验室

Generator Interactive Simulation Lab（GIS Lab）以可验证的物理模型、交互动画和实验任务讲解发电机原理。首期聚焦水轮驱动、同步发电和三相负载。

当前已完成 **P01-T04 首页、导航和实验壳**。基础入口可在 Windows 启动。

按 [Windows 环境方案](docs/11-ENVIRONMENT_SETUP.md) 设置 SoftEnv 缓存后，在项目根目录执行以下命令。开发服务地址以终端输出为准。

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd dev
```

运行 `pnpm.cmd build` 完成类型检查并生成 `dist/`，再运行 `pnpm.cmd preview` 在本机预览构建产物。

```powershell
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd test:e2e
```

端到端测试使用本机 Chrome 和 Edge，并自动启动独立的回环测试服务。运行详情见 [测试计划](docs/10-TEST_PLAN.md#p01-t03-工程检查与冒烟测试)。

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
