# 02 技术调研与选型

以下为 Phase 00 建议。复杂度、维护和安装成本以一套 Windows 单机离线教学实验为基线。性能判断作为待测假设，采用 [10 测试](10-TEST_PLAN.md) 的预算验证。

| 选型面 | 主方案 | 候选与优势 | 取舍及采用条件 |
| --- | --- | --- | --- |
| 前端 | React 19.x + TS + Vite | Vue 3 Composition API、SFC、Pinia 提供完整体验。纯 DOM 依赖少 | 两框架均可离线且 UI 帧率主要取决于订阅。React 的外部快照 API、组件及潜在 R3F 复用适合分区面板。Vue 是完整替代方案，模型接口可原样使用 |
| 结构、相量、功率三角形 | SVG | Canvas 适合高数量元素，原生 WebGL 适合高 GPU 并行绘图 | SVG 文本、放缩、聚焦及低对象数易维护。Canvas 要自建命中/无障碍，WebGL 要维护资源及硬件回退 |
| 3D | Phase 08 先 SVG 剖面，按需加入 3D | Three.js 管控场景和生命周期，R3F 为 React 声明式包装，须核对 React/renderer 版本 | 空间结构解释显著受益且 2D 完整验收后才评估。GPU 不可用时保留 2D。避免重复一套物理时钟 |
| 图表 | ECharts 按需导入，趋势用 Canvas | Plotly 有专业图型及 3D/WebGL，适合未来高级可视化。原生 Canvas 可控制关键波形的固定窗口 | ECharts 适合常规时序、坐标及游标，固定刷新率可负担。P05 首用 SVG 波形 P08 引入趋势引擎，实测后才调整。统一读数表补充可访问性 |
| 数学 | TS `number` 双精度，小型复数与 pu 核心 | Python + NumPy/SciPy 可做独立基准或刚性参考，Windows 运行时和桥接成本较高。Wasm 支持高吞吐内核，有 Rust/C 工具链、复制与调试成本 | 低维相量/ODE 先用 TS，纯函数允许 Node 统计及浏览器共用。EMT 或预算超限才按性能剖析决定迁移模块 |
| 状态 | 外部快照 store + `useSyncExternalStore`，局部表单用 React state | Zustand 可简化选择器，Redux Toolkit 日志和约束丰富，Pinia 随 Vue | 事件和快照来自引擎，减少跨层双写。场景多到发生状态复杂性时再评估成熟 store |
| 调度 | 专用 Worker + 单调墙钟目标 + 固定整数 tick，绘制用 rAF | 全主线程方案易调试。Node 后端支持更重计算但增加部署进程 | Worker 隔离 UI 峰值，消息克隆和后台节流均需测试。浏览器隐藏时主动暂停实时模式。Node 测试用同步 adapter |
| 积分 | 固定步 RK4，代数每子阶段重解 | Euler 是基本对照，Heun 计算少但二阶。Dormand–Prince 适合误差可调非刚性。隐式/Radau 类适用于刚性但实现和事件处理复杂 | 默认 2 ms，半步长测收敛，事件切分。EMT 立项后单独规定隐式/多率、误差预算及网络算法 |
| 测试 | Vitest + Playwright Chromium，Chrome/Edge 已有渠道 | Node 原生测试依赖更少。Cypress 有交互调试，不过项目已有跨浏览器验收规划 | 纯数学测试运行在 Node，Playwright 验证可访问性、Worker、构建产物和离线。画面截帧做辅助判据 |
| 部署 | Vite 静态产物 + Node 回环静态服务，哈希路由 | Electron 可整合发行但带来可执行体积、签名和升级成本。PWA 缓存支持访问后离线，恢复与 schema 升级更复杂 | 首版离线文件随产物交付并使用回环 HTTP，避免 file URL 的 Worker/模块限制；桌面封装独立评估 |

## 兼容与锁定

Node 24 LTS 为运行线，Phase 01 核对合适补丁与 Vite/Vitest/TypeScript 组合并固定锁文件。备选整套为 Vue 3 + TS + Vite、同一 Worker/求解器、ECharts 和 Playwright。React 与 Vue 的比较主要影响 UI 层与 3D 集成；给定同一数值核心，两者物理模型计算能力相同。详细路径及缺失依赖见[环境方案](11-ENVIRONMENT_SETUP.md)。

资料：[React 版本](https://react.dev/versions)、[React 外部 store](https://react.dev/reference/react/useSyncExternalStore)、[Vue 指南](https://vuejs.org/guide/introduction.html)、[Vite 起步](https://vite.dev/guide/)、[Node 发布线](https://nodejs.org/en/about/previous-releases)。

资料：[Three.js 与 R3F](https://r3f.docs.pmnd.rs/getting-started/introduction)、[ECharts 渲染器](https://echarts.apache.org/handbook/en/best-practices/canvas-vs-svg/)、[Plotly.js](https://plotly.com/javascript/)、[Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)、[rAF](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)。

资料：[SciPy 数值积分](https://docs.scipy.org/doc/scipy/reference/generated/scipy.integrate.solve_ivp.html)、[Vitest](https://vitest.dev/guide/)、[Playwright 浏览器](https://playwright.dev/docs/browsers)。
