# 15 风电、DFIG 与 PMSG 扩展

Phase 10 交付导航、模块能力描述、类型契约、装配样例及测试桩。运行中的 DFIG、PMSG、变流器与风轮算例各自等待后续立项。

P10-T01 入口为 `#/wind`，默认显示风轮。分支地址为 `#/wind/turbine`、`#/wind/dfig`、`#/wind/pmsg`。版本 1 标识场景描述，计划端口仅供教学浏览。

```mermaid
flowchart LR
  Wind["风速 / β"] --> Turbine["风轮与轴系"]
  Turbine --> DFIG["DFIG 机电模型"]
  DFIG -->|定子 AC| Bus["PCC"]
  DFIG <-->|转子 AC| RSC["转子侧变流器"]
  RSC <-->|DC| DC["直流母线"]
  DC <-->|DC| GSC["网侧变流器"]
  GSC <-->|电网 AC| Bus
  Control["坐标变换 / 功率控制 / 电流限制"] --> RSC
  Control --> GSC
```

## 契约

| 模块 | 输入与输出 | 预留状态/验证 |
| --- | --- | --- |
| WindTurbine | `v,ρair,A,R,β,ω` → `λ=Rω/v, Paero=.5ρair A Cp(λ,β)v³`、转矩机械端口 | v=0 与低速使用明确有效域/有限转矩策略；额定点、Cp 上限及机械功率闭合另立 fixture |
| DriveTrain | 机械端口、可选齿轮比 | 低速轴/高速轴、电机转矩。后续双质量，允许刚性近似 |
| DfigMachine | 定子 AC、转子 AC、机械三个端口，机组基准和帧 | 可提供稳态或 dq 磁链，正负滑差都支持转子侧双向功率。与 Hydro 通过共同引擎注册装配 |
| Converter | AC+DC 双向端口，电流指令、限制与运行模式 | 平均值/PWM 两种能力标识。端口带失效码、功率方向、样本时间，DC 电压约束独立 |
| DcLink | 端口 `Vdc,Idc,Pdc`，电容储能 | `Wdc=.5 Cdc Vdc², dWdc/dt=Pr−Pgsc−Ploss`；Pr 指机器转子输出至 RSC，Pgsc 为 GSC 注入 PCC。损耗集合明示，互连交界处功率残差可测 |
| DqTransform | abc ↔ dq0，角度、iq 符号、幅值协议显式 | 默认功率不变 Park，d 行为 cos、q 行为 −sin、零序 1/√3；ABC 瞬时值。功率 `P=vd id+vq iq+v0 i0`，平衡 Q 为 `vq id−vd iq`，角度由 PLL/参考系提供。端口转到相 RMS 时显式换算 |
| VectorControl | `P*,Q* 或 Vdc*`、角度、实测电流及电压 → dq 电流/电压指令 | RSC 可按定子 P/Q 调节，GSC 维护 DC 电压与网侧无功。状态机管理限幅、饱和、上电，配合调步策略 |
| PmsgMachine | 风轮、PMSG、全功率变流器、网侧端口 | 共享 DC、坐标变换、图表及事件机制，单独磁链和控制器 |

软件实现优先复用公共单位、拓扑/事件/Worker、历史及场景壳。网络求解可注册新 algebraic block。对至少两个同时有功率方向的 AC 端口以及 DC 端口进行假实现契约验证，测试引擎和 Hydro 操作回归。双视图与实验记录仅订阅通道和能力描述，某实验没有的量显示对应空值和原因。P10 用 mock 数据验证转子输入或输出均可表示。

### P10-T02 端口约定

`positive` 表示功率正方向，out 为流出所属模块，in 为流入，负值反向。机械和直流端口功率为 W。相 RMS 使用三相 MVA、线电压 kV 和频率 Hz 基准，电压与电流为 pu，功率为 MW、Mvar。瞬时 ABC 和 dq0 使用 V、A、W、var。采样包含整数 tick 和秒。

通过 `phaseRmsToAbc` 按正序相量参考角重建瞬时值，再调用 `abcToDqPort` 指定旋转参考系。Park 变换采用 √(2/3) 缩放及负正弦 q 轴，零序按 1/√3 求和。直连要求有效状态、同类端口、同帧和同一采样，交流端还要求基准一致，带参考角的帧要求参考源和角度一致。

### P10-T03 装配验收

`createWindTestRegistry` 在生产模型集合上增加 dfig-contract-mock v1，仅供集成测试。机械轴、定子、转子、两侧变流器和直流母线端口从同一已提交帧生成。转子端与变流器间采用明确的相 RMS → ABC → dq0 转换。

夹具使用人工功率分配 Pₛ=0.8Sᵦ、Pr=−sSᵦ、Pgsc=0.75Pr、Ploss=0.01|Pr|，其中 Sᵦ=10 MVA。轴输入为 Pₛ+Pr，损耗计入转子侧变流器。直流储能为引擎连续状态，初值 1 MJ，C=2 F，Vdc=√(2Wdc/C)。正负滑差下均核对端口方向和储能变化。该分配仅用于契约验证。

Phase 10 已通过扩展验收。后续先标定风轮和轴系，再验证 DFIG 与变流器的实际控制，PMSG 另行建模。

## Phase 10 之后建议路线

1. 标定风轮与刚性轴系，提供自洽稳态与初值求解，比较不同滑差区域的定子、转子及总功率。
2. 增加 DFIG 平均值 RSC/GSC、直流母线及 dq 座标控制，在恒定风速和有限幅阶跃下核验双向能量账本。对照 WECC Type 3 的模块划分及适用范围。
3. 增强 PMSG 方案和两机型对比。多率、故障和 EMT 按变更流程另立数值求解与标定任务。
4. 评估模型组合和接口影响，保留现有 Hydro 配置、端口和导出版本的兼容路径。

资料：[WECC Type 3 模型说明](https://www.wecc.org/sites/default/files/documents/program/2024/Report_on_WT3_Model_Description_PP012313.pdf)、[WECC 风电动态模型指南](https://www.wecc.org/sites/default/files/documents/meeting/2024/WECC%20Wind%20Plant%20Dynamic%20Modeling%20Guidelines.pdf)。
