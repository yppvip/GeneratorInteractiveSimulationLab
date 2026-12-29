# 03 系统架构

## 总体架构与层级

```mermaid
flowchart TB
   Windows["Windows / 回环 HTTP"]
   Windows --> UI["浏览器：导航、实验页、图表"]
   UI --> Bridge["命令与只读快照桥"]
   Bridge <--> Worker["Worker：仿真运行时"]
   Worker --> Engine["公共引擎：时钟、事件、求解、历史"]
   Engine --> Model["注册实验 / 机组模型 / 网络"]
   Model --> Math["SI / pu / 复数 / 线性代数"]
   Bridge --> Persist["实验记录 / 导出"]
```

**依赖方向**为 UI → application → sim contracts。Worker 经 application 的消息协议调用 engine。模型依赖 contracts/math，公共引擎只依赖 contracts/math；入口装配实验注册表将二者连接。历史和持久化用普通序列化数据。Hydro 与 Cage 分别拥有配置、模型、预设及适配视图。DFIG 接入独立拓扑与多端口场景，公共 UI 依靠 `capabilities` 和命名通道订阅。

## 模块关系与引擎

```mermaid
flowchart LR
   Shell["首页 / 路由 / 实验壳"] --> Lab["实验注册表"]
   Lab --> Hydro["水轮机 / 同步机"]
   Lab --> Cage["异步机 / 对比"]
   Lab --> Future["风电 / DFIG 契约"]
   Shell --> Panels["参数 / 仪表 / 波形 / 引导"]
   Shell --> Transport["传输与读数 store"]
   Transport --> Run["实例与操作状态机"]
   Run --> Step["固定步及事件排序"]
   Step --> Algebra["代数网络与输出"]
   Step --> RHS["转子 / 水路 / 控制导数"]
   Algebra --> RHS
   Step --> Ring["采样、事件与快照"]
   Ring --> Transport
```

## 接口及所有权

| 契约 | 预计内容 | 责任 |
| --- | --- | --- |
| ModelDescriptor | id、version、capabilities、参数 schema、通道、默认 preset | 注册表具备显式版本，元数据对 UI 开放 |
| initialize(config, topology) | profile、x0、z0、diagnostics，或 typed error | 场景初始化负责求根、平衡及范围检验 |
| evaluate(t, x, inputs, topology) | algebraic z、derivatives、diagnostics | 纯函数，每次 RK 子阶段按一致的 x 重解网络，测试时可离开 Worker |
| handleEvent(event, checkpoint) | topology、inputs、可声明的状态跳变、结果与诊断 | 拓扑/离散控制切换，跳变需由模型显式声明 |
| observe(tick, x, z) | 具版本、单位和有效性的不可变通道快照 | 一次发布供 UI、历史和导出复用 |
| Digital / electrical / mechanical port | id、domain、单位/基准、符号、方向、帧、量值 | 接线由场景定义。网络集中求解，模块通过端口交互 |
| Command / Snapshot | runId、generation、seq、tick、schemaVersion；命令带 payload，快照带 data/quality | Worker 确认 accepted/rejected/applied。UI 不提前显示为已应用 |

Worker 唯一写入仿真状态。应用 store 保存最近两份可供插值的快照以及去重的事件状态，UI 局部保留编辑草稿。模式切换、切实验和复位更新 generation，晚到消息依据 runId、generation、seq 丢弃。对比实验用两个独立上下文，有可选公共命令屏障，等双方在同一目标 tick 确认再放行。UI 与引擎用结构化克隆，小数据优先。高频数组采样分析后再用可转移缓冲区。

P09-T03 的 `CompareSession` 连接两个 `SimBridge`，各自保留运行标识、代际、事件和历史。公共 `SimulationClock` 只计算目标 tick。两侧引擎保持就绪或暂停，按 `step.ticks` 逐步提交后各发布一次。省略数量时仍为单步，单批最多 64 步。期间收到的设定在下一共同边界派发，按各自命令序号和 `appliedTick` 等待双方确认。单侧复位后暂停比较，追赶只推进落后实例。离开页面时取消计时并终止两个 Worker。

P09-T04 的课程样例复用公共屏障，依次确认双机复位、边界设定和限长步进。观测时刻由预设指定，最后一批只推进剩余步数。双方确认后才显示样例结果，手动修改或重新播放时清除样例标识。

P10-T02 在 `sim/contracts/ports.ts` 定义端口数据，在 `models/wind/contracts.ts` 定义风电模块与显式转换。端口样本携带 tick、时间和单位，模型可按帧检查连接兼容性。P10-T03 由 `sim/worker/registry.ts` 统一装配生产模型。风电测试独立调用该工厂并追加 DFIG 测试桩，测试端口读取已提交的快照。

## 时钟、事件与生命周期

```mermaid
stateDiagram-v2
    [*] --> Loading
    Loading --> Ready: 初始化成功
    Loading --> Faulted: 初始化失败
    Ready --> Running: 播放
    Ready --> Faulted: 当前边界求解失败
    Running --> Paused: 暂停或窗口隐藏
    Paused --> Running: 用户恢复
    Paused --> Paused: 单步
    Ready --> Paused: 单步
    Running --> Faulted: 越界或求解失败
    Paused --> Faulted: 单步失败
    Ready --> Loading: 复位
    Paused --> Loading: 复位
    Running --> Loading: 复位
    Faulted --> Loading: 复位
```

1. 采用整数 tick，仿真秒 (t=k·h)，默认 h=2 ms。单调墙钟从 Worker 包装器注入，用累计时间及播放倍率决定目标 tick，允许按批最多推进 64 步，并把后续任务让回事件循环。实时落后 >250 ms 暂停并显示原因，保留状态。慢放或掉帧时仿真物理步长相同。
2. 对 tick k 已提交的状态，按 `(targetTick, seq)` 验证并应用边界命令，条件命令在同阶段前序命令完成后对预事件解校验。当前快照上提交的命令目标为下一可接受边界，记录实际 appliedTick。暂停可在当前边界应用参数并重评代数，模拟时间不变。单步恰推进一个 h。复位恢复场景初值并清空本场景运行队列和临时环形历史。
3. 以边界代数解、四次 RK4 RHS 及终点代数解计算候选。积分内检测连续保护与限幅，必要时对越限区间做二分并切分到事件时刻，事件定位目标 ≤10 µs；固定上限 12 次切分尝试，超限进入诊断。人工计划事件在 tick 边界应用。保护前后共享同一时间顺序并记录事件偏移，阶段测试对非光滑区间使用相同事件语义。
4. 候选有限性、求解残差和模型约束通过后原子提交。失败保留最后已提交状态和诊断。命令独立返回拒绝原因，如输入越域或同期未通过；求解故障进入 Faulted。
5. 快照约 20 Hz 墙钟发布，采样历史按仿真时间固定 10 Hz，关键事件插入前后样本带序号。rAF 只驱动 UI，用最近快照显示相位或短区间内插，暂停和切拓扑时停止、清空跨段插值。三个时钟分别为墙时、物理仿真时和画面时。

### P02-T01 时钟实现

`SimulationClock` 在构造时固定步长为 1 ms 或 2 ms（默认 2 ms），接收单调墙钟函数 `now()`（ms）。时钟以整数 tick 为唯一已提交的时间状态，快照中的模拟时间为 `t=k·(h_ms/1000)`（s）。

- 运行期间按倍率分段记录墙钟时间差。尚未提交的目标模拟时间为 `B=Σ(r_i·Δw_i)`（ms）。可推进的整步数为 `floor(B/h_ms)`，每批最多 64 步。倍率改变前以旧倍率累计经过的墙时，已累计的不足一整步余量继续保留。
- 已成功提交的步按时间顺序扣除对应分段中的模拟时间。未提交的墙钟落后量为 `L=Σ(B_i/r_i)`（ms），因此改变倍率后旧区间仍按原倍率核算。超过 250 ms 时先暂停并给出诊断，保留最后提交 tick。浮点边界容差为 1e−9 ms，仅用于墙钟分段运算。
- 纯生命周期状态机管理 Loading、Ready、Running、Paused、Faulted。手动暂停、隐藏事件与落后保护清除未提交的墙时预算。恢复播放重新锚定墙钟，窗口重新可见后等待显式播放。单步在 Ready/Paused 执行一次成功提交，复位进入 Loading 并恢复 tick 0 和初始倍率，场景初始化成功后进入 Ready。
- 同步步进回调接收当前及下一 tick、模拟秒和固定步长，成功提交才增加 tick。回调失败或抛错进入 Faulted。墙钟无效或回退也进入 Faulted。时钟快照为只读副本，生命周期状态类型由公共 contracts 与工具栏共享。

P02-T05 接入重置后的历史及重放。P02-T06 的 Worker 调度与快照订阅见下文。

### P02-T02 固定步积分与连续事件定位

`integrator.ts` 提供纯 TypeScript 的 `rk4Step` 和 `integrateStep`。固定 tick 的起止时间可直接使用 `SimulationClock` 回调中的 `simulatedTime` 与 `nextSimulatedTime`（s），事件切分只发生在该区间内。

- 对 `x'=f(t,x)` 使用经典四阶 RK4，`k1=f(t,x)`、`k2=f(t+h/2,x+h·k1/2)`、`k3=f(t+h/2,x+h·k2/2)`、`k4=f(t+h,x+h·k3)`，候选为 `x+h(k1+2k2+2k3+k4)/6`。每个子阶段重新求值微分方程与代数关系，实际终点候选另行求值，供引擎检查网络残差和约束。
- 连续事件由有限实数判据、上升/下降/双向跨越方向及处理回调组成。候选子区间端点构成符号跨越区间后，以同一起点反复 RK4 试算二分，定位区间宽度不大于 10 µs。每个定位最多 12 次二分，每个固定步最多处理 12 次连续事件。方向性事件在起点恰好为零并向相应方向越限时可定位到起点，双向事件从零离开时不视为再次跨越。
- 多个事件按定位时刻排序，等时按声明顺序处理。同一数值边界后续事件用前序处理后的候选状态重新检查条件。事件返回的新状态及上下文在切分点重新求值，再积分至固定 tick 原终点，并给出事件时间、相对 tick 起点的偏移及前后候选。
- 时间、状态及导数维度和有限性由积分器校验，模型代数有效性及残差由求值回调判定。状态和导数采用只读副本，求值与事件处理回调使用不可变的模型上下文和代数结果。任一求值、定位、处理或切分失败返回带时间、阶段或事件 ID 的诊断，由引擎保留整个固定步之前的提交状态。

符号区间定位适用于候选子区间内判据连续且每个判据至多一次跨越的工况。切触零点或同一子区间内多次过零可能需要更细的事件监测，试算阶段发生无效代数解时直接返回故障。

### P02-T03 参数与单位边界

模型、引擎与控件共享 `sim/contracts/parameters.ts` 中的规范键、类型及元数据。输入在场景边界按字典单位校验，`sim/math/perUnit.ts` 由三相功率、线电压、频率、极对数及惯量常数构建基准。相量和瞬时三元组分别标识为 `phaseRms` 与 `instantaneousABC`。复数运算由 `sim/math/complex.ts` 提供。

参数校验返回只读候选或逐键错误。模型检查拓扑、平衡初值和组合域，引擎按事件顺序提交。

### P02-T04 模型接口与计划事件

`sim/contracts/model.ts` 定义同步纯函数契约，`sim/core/engine.ts` 提供 `ModelRegistry` 和 `SimulationEngine`。注册表按模型 ID 和版本查找描述符，校验参数、通道和限位声明。一个引擎持有一个运行实例，`snapshot` 提供运行标识、时钟、最近提交的模型帧及诊断。

1. 初始化选择模型声明的字典默认值，合并场景输入。时钟持有步长与倍率，模型上下文持有输入及离散状态，拓扑使用 `connectionMode`。引擎依次调用 `initialize`、`evaluate` 和 `observe(point, tick)`，初始化失败进入 Faulted 并保留原因。
2. `schedule` 校验版本、运行 ID、代际、目标 tick、序号与载荷形状。接受表示入队。目标 tick 是执行命令的起始边界，按 `(targetTick, seq)` 排序。就绪或暂停时可调用 `applyBoundary` 原地提交，后续同边界命令须使用更大序号。
3. 每条命令先按当前候选校验输入，`handleEvent` 读取前序命令重解后的检查点及拟议输入。条件拒绝保留原候选并继续处理后续命令。成功时只应用明确返回的状态跳变及离散更新，重新求值和观测，记录 `appliedTick` 与前后帧。
4. 单步或批次推进通过 `integrateStep` 求解固定区间。每个子阶段检查向量维度、有限性、代数结果与模型回调报告的残差。终点通道必须符合声明和字典。整步成功后提交帧并移除已处理的计划，时钟增加一个 tick。求解失败保留上一提交帧和 tick，进入 Faulted。
5. 每次调用返回成功提交的帧、命令结果和步内连续事件，批次中已完成的步独立保留。复位递增代际、清空待执行队列并重新初始化。

### P02-T05 历史、事件日志与重置

引擎为每个运行代际创建一个 `SimulationHistory`。读取 `engine.history` 得到带运行标识、步长、采样率的只读快照。`samples` 和 `events` 各自提供按提交顺序排列的 `rows`、`firstTick`、`lastTick` 和 `truncated`。空窗口的首尾 tick 均为 null。容量分别为 6000 和 1000，首次覆盖最早记录时标记截断。

- 初始化成功时采样 tick 0。此后以 `k mod (100 ms / h) = 0` 选取常规帧。采样边界有命令时，常规帧取该边界最后一次成功提交的状态。暂停修改和随下一步提交的同一组命令得到相同的采样结果。
- 命令行保留原始 `EventOutcome`，按目标 tick 和 seq 排列。应用行含 `appliedTick` 和前后帧，拒绝行含原因。连续事件行使用区间起点 tick 和步内序号，保留定位偏移、时间区间宽度及前后积分点。
- 每次成功事务单独写入。失败时仅追加带最后已提交 tick 的诊断，故障时间沿用求解器报告。复位先换代并清空两个窗口，再初始化。旧代际命令由 `schedule` 拒绝。

### P02-T06 Worker、状态桥接与运行 demo

`sim/contracts/worker.ts` 定义控制命令和快照。水轮入口挂载时，`SimBridge` 创建独立模块 Worker，发送带 `runId`、`generation`、协议版本和命令 `seq` 的初始化消息。离开页面时移除可见性监听并终止 Worker。Worker 注册 `rotor-mock` v1，以 `performance.now()` 作为单调墙钟。

1. 运行时每 50 ms 请求一次批次，最多推进 64 tick。存在积压时用零延时任务继续，批次之间允许处理命令。常规快照在积压清空后发布，操作确认、暂停、复位和故障即时发布。10 Hz 历史保存在引擎内。
2. 命令序号与快照发布序号分别递增。计划命令可指定目标 tick，实时修改默认取 Worker 当前边界。就绪或暂停时原地提交，运行时随固定步提交。入队回复为 `accepted`，实际提交后返回 `applied` 和 `appliedTick`，拒绝回复携带原因。
3. 复位请求使用旧代际，桥接先清空视图并切换到期望的新代际。Worker 复位引擎、取消待处理调度及未完成命令。两端过滤不匹配的版本、运行标识、代际和过期序号。快照还须满足帧与时钟 tick 一致，且 tick 单调。
4. `SnapshotStore` 冻结结构化克隆后的数据，保存当前快照、可用于插值的上一份运行快照及最近事件结果。暂停、复位和命令生效时清除上一帧。React 通过 `useSyncExternalStore` 读取同一份快照中的时间、倍率及仪表读数。
5. 文档 `visibilitychange` 传递隐藏状态。隐藏时暂停，恢复可见后等待播放。Worker 启动、传输或运行异常显示故障，用户可复位重建连接。

### P07-T06 动态实验

Worker 注册 sync-dynamic v1。动态控制面板与闭环基准测试共享 `src/presets/dynamics.json` 和扰动参数。场景切换创建新的运行实例，复位递增代际。控制器输入取自已提交的模型上下文，限位状态和功角取自同一帧的代数解。

P09-T02 注册 induction-cage v1。转速事件在引擎离散上下文中保存边界角度 θ₀ 与时刻 t₀，转子机械角按 θr = θ₀ + 2πn(t − t₀)/60 解析计算，旋转场机械角为 θg/p。两角只在 SVG 显示时按 1/25 缩放。机端相量与三相波形使用原始电网相位 θg，复位和重放沿用公共代际与历史规则。

### P08-T01 趋势数据

实验启用 trackHistory 后，Worker 在发布时从两个历史环读取新增和替换行。读取增量只重置发布计数，保留引擎完整历史。接收端通过运行标识、代际和发布序号过滤旧消息，按 tick 替换末条常规样本，按提交顺序追加事件，沿用 6000 和 1000 条上限。复位清空趋势和游标。图表从同一份只读快照读取样本、事件前后帧和最后有效状态。

## 配置及目录

| 预计路径 | 职责 |
| --- | --- |
| `src/app/`、`src/ui/` | 路由、实验壳、公共可访问组件、图表 adapter |
| `src/application/` | 路由注册、Worker bridge、快照 store |
| `src/sim/contracts/`、`src/sim/core/`、`src/sim/math/` | 模型/端口/参数协议、时钟/求解/历史、物理数学 |
| `src/sim/worker/` | 浏览器 Worker 入口、消息协议、生命周期调度 |
| `src/models/hydro/`、`src/models/sync/`、`src/models/induction/` | 物理模型和就地单测 |
| `src/models/network/`、`src/models/control/` | 负载/电网/拓扑、GOV/AVR |
| `src/labs/`、`src/presets/`、`src/data/` | 教学场景、版本化实验预设、记录和导出 |
| `tests/unit/`、`tests/fixtures/`、`tests/integration/`、`tests/e2e/` | 数学、静态算例、耦合、端到端 |
| `scripts/`、`docs/` | Windows 启动/自检及项目文档 |

项目配置采用 `package.json`、锁文件、`tsconfig.json`、`vite.config.ts`、`vitest.config.ts`、`playwright.config.ts`。参数 schema 类型化，场景 JSON 包含 `schemaVersion, presetId, modelVersions, units, topology, initial, inputs, events, limits`，严格校验范围与组合约束。实验入口用哈希路由支持回环静态发布。

P01-T06 的静态发布入口为 `scripts/serve-static.mjs`，默认使用固定 origin `http://127.0.0.1:4173/`。服务从真实路径确认文件位于构建目录内，检验请求主机、HTTP 方法、路径和资源类型，缺失路径返回 404。启动检查构建 HTML 入口及其引用的本地脚本和链接资源，端口冲突明确退出并给出提示。

## 存储、导出与诊断

P08-T05 按 t = k × h 对齐整数毫秒，取共同采样时间及重合的末帧，不插值。转速按 n = ωpu × 60fb/p 换算为 rpm，滤波电压按 V = Vpu × Vb,LL 换算为 V。事件按原始时刻列出，连续事件保留步内偏移。CSV 含初始输入、单位、采样、末帧和实际事件。JSON 使用记录 schemaVersion 1，导入验证通过后重新分配 ID，避免覆盖同名记录。

P08-T04 的记录 schemaVersion 为 1。记录包含 id、创建时间、presetId、模型 ID 与版本、topology、inputs、units、limits、stepMs、sampleHz、initial、final、samples、events 和质量标志。接收端保留首帧，避免 tick 0 的同边界命令覆盖初始输入。记录及按工况检索的摘要由同一事务写入 IndexedDB。仅在提交完成后确认保存，失败降级到页面内存。

恢复使用独立 Worker 和新 runId。根据原始输入初始化，按目标 tick、seq 逐步重放，末 tick 的命令只提交边界。连续事件由引擎再定位，核对命令结果、连续事件与终点帧。成功后接管当前实验，后续命令序号从已用最大序号之后开始。重放只恢复已提交的物理状态，墙钟、倍率和未执行命令不参与重放。

- 引擎环形历史每场景最多 6000 个常规采样行及 1000 条事件，覆盖旧记录时报告截断，并记录首尾 tick。临时缓冲由 runId 和 generation 隔离。P08 用户显式保存记录至 IndexedDB，回环固定主机及端口确保同 origin。配额/迁移失败反馈，保留内存记录供导出。
- CSV 输出 UTF-8 及带单位列名，数值使用小数点及稳定精度，字符串列采取标准 CSV 引号与表格公式中和。JSON 包含 schema、模型、输入、单位、实际事件、采样率、质量码。可读入兼容 JSON 重放，按 schema 迁移，未知版本明确拒绝。导出只写用户选定位置。
- 日志结构含级别、runId、tick、substep、模块、错误码、原因与参数键。发布默认简洁摘要，诊断面板可打开详细日志及最后有效状态。任何数值错误均使用显式空值及诊断避免误读；高频同一错误合并并更新计数。无运行遥测请求。
- 模型测试可通过直接调用 evaluate 和虚拟时钟运行同一引擎。Worker 与应用测试覆盖消息取消、重复事件、reset generation 和桥接断线。参考 [Worker](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers) 与 [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)。
