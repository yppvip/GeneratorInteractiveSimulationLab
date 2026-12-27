# 05 参数字典

代码键即英文名称，中文界面与物理符号独立映射。下表覆盖首版到 P09 的公开输入、状态及读数。实现中使用规范键，SI 输入仅在边界转换一次。所有数值为有限双精度，整数、枚举及布尔另标。范围的 “模型域” 由 [M 公式](04-PHYSICAL_MODELS.md)动态校验。没有有意义的固定状态上界时使用有限性、守恒和场景轨迹限值校验。空值只允许显式标有 “空值” 的读数。

编辑列中，“复位”表示可修改结构参数并重建场景，“预设”表示可编辑场景参数并重建或按拓扑规则加载，“步”表示以有序事件修改，“只读”表示引擎产生。类 S 为结构、C 为控制输入或外部边界、X 为积分或离散状态、O 为计算输出。影响列连接 [逐组影响表](06-PARAMETER_RELATIONSHIPS.md)，同组并列量按各自路径读取直接、间接、孤网/并网和暂/稳态解释。手动目标和物理状态分开存储，避免重复写入。

| 中文 | 英文键 | 符号 | 单位及类型 | 默认 | 最小～最大或枚举 | 编辑 | 类 | 公式/影响 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 三相功率基准 | basePower | Sb | MVA | 10 | 0.1～1000 | 复位 | S | 公约/E01 |
| 线电压基准 | baseLineVoltage | Vb,LL | kV | 6.3 | 0.2～35 | 复位 | S | 公约/E01 |
| 基准频率 | baseFrequency | fb | Hz | 50 | 45～65 | 复位 | S | 公约/E01 |
| 机组极对数 | polePairs | p | 个，整数 | 12，异步示例 2 | 1～40 | 复位 | S | M05/06/13,E02 |
| 相电压/电流/阻抗基准 | phaseVoltageBase / currentBase / impedanceBase | Vb,ph / Ib / Zb | V / A / Ω | 3637.307 / 916.429 / 3.969 | 正数，由基准推导 | 只读 | O | 公约/E01 |
| 机械角速/转矩基准 | shaftSpeedBase / torqueBase | ωmb / Tb | rad/s / N·m | 26.17994 / 381971.86 | 正数，由基准推导 | 只读 | O | 公约/E02 |
| 水密度 | waterDensity | ρ | kg/m³ | 1000 | 950～1050 | 复位 | S | M01/E03 |
| 重力加速度 | gravity | g | m/s² | 9.81 | 9.7～9.9 | 复位 | S | M01/E03 |
| 水头基准 | headBase | Hb | m | 45 | 5～80 | 复位 | S | M01/E03 |
| 流量基准 | flowBase | Qb | m³/s | 25 | 1～100 | 复位 | S | M01/E03 |
| 净水头 | netHead | Hn | m | 45 | 0～80，L3 ≥5 | 步 | C | M01/E03 |
| 导叶目标/偏置 | gateCommand / gateBias | u_cmd / ubias | 1 | .70 / 按平衡 | 0～1，L3 开度下限 .05 | 步/预设 | C | M01/11,E04 |
| 导叶实际开度 | gateOpening | u | 1 | .70 或平衡值 | 0～1，L3 ≥.05 | 只读 | X（L1 为 O） | M01/11,E04 |
| 水柱时间常数 | waterStartingTime | Tw | s | 1.5 | 0.5～5 | 复位 | S | M01/E03 |
| 相对流量 | waterFlowPu | q | pu | .70 或平衡值 | [0,√(80/5)]，动态配组合域 | 只读 | X（L1 为 O） | M01/E03 |
| 流量/有效水头 | flow / turbineHead | Q / Ht | m³/s / m | 17.5 / 45 | 非负，动态组合域 | 只读 | O | M01/E03 |
| 水力功率 | hydraulicPower | Ph | MW | 7.725375 | 非负，按有效输入计算 | 只读 | O | M01/E03 |
| 水轮效率 | turbineEfficiency | η | 1 | .90 | .50～.95 | 预设 | S | M02/E05 |
| 轴功率/驱动转矩 | mechanicalPower / mechanicalTorque | Pm / Tm | MW / N·m | 6.9528375 / 265578.83 | 水力台非负，低速域受限 | 只读 | O | M02/E05 |
| 轴输入/反扭矩演示 | demoDriveTorque / demoCounterTorque | Tin / Tload | pu | 0 / 0 | −1.5～1.5 | 步 | C | M02/05,E05 |
| 转动惯量常数 | inertiaConstant | Hj | s | 3 | 1～10 | 复位 | S | M05/E06 |
| 转动惯量 | shaftInertia | J | kg·m² | 87541.503 | 正数，按 Hj 等推导 | 只读 | O | M05/E06 |
| 增量阻尼 | damping | D | pu | .5 | 0～3 | 复位 | S | M05/E06 |
| 给定转速 | shaftSpeedCommand | n_cmd | rpm | 250 | 0～2×额定；P05 带载 ≥0.5×额定 | 步 | C | M05/06,E06 |
| 转子机械角/速度 | rotorAngle / rotorSpeedPu | θm / ωpu | rad / pu | (π/2)/p / 1 | 角连续 / .50～1.30（动态） | 只读 | X | M05/E06 |
| 转速/基波频率 | shaftSpeed / machineFrequency | n / f | rpm / Hz | 250 / 50 | 模型域，频率上界按 p 与 n | 只读 | O | M05/06,E02 |
| 功角/动能 | powerAngle / kineticEnergy | δ / Ek | rad / MJ | 0 / 30 | 显示 ±π / 动态域 [7.5,50.7]（默认 Hj、Sb） | 只读 | O | M05/E06 |
| 手动励磁电流 | fieldCurrentCommand | If,cmd | A | 100 | 0～200 | 步 | C | M06/12,E07 |
| 场电流/实际磁通 | fieldCurrent / poleFlux | If / Φ | A / Wb | 100 / .172354 | 0～200 / [0,1.433 Φb] | 只读 | X（AVR 归一化状态）/ O | M06/12,E07 |
| 磁通基准/场电流基准 | fluxBase / fieldCurrentBase | Φb / Ifb | Wb / A | .172354 / 100 | 标定正值 / 100 | 只读 | O / S | M06/E07 |
| 串联匝数/绕组系数 | turnsPerPhase / windingFactor | N / kw | 匝，整数 / 1 | 100 / .95 | 20～300 / .70～1 | 复位 | S | M06/E07 |
| 内部基波 EMF | internalEmf | E | 复数相 RMS，pu | 1∠0 | 模型域 | 只读 | O | M06/E07 |
| 电枢电阻/同步电抗 | statorResistance / synchronousReactance | Ra / Xs,b | pu | .02 / 1.2 | 0～.1 / .2～3 | 复位 | S | M03/E08 |
| 直/交轴电抗 | directReactance / quadratureReactance | Xd,b / Xq,b | pu | 1.6 / .9 | .2～3，Xd≥Xq | 复位 | S | M04/E08 |
| 端口拓扑类型 | connectionMode | mode | 枚举 | open | open / fixedSpeedLoad / island / grid | 步，受场景门禁 | C | M09/10/14,E09 |
| 发电机类型 | machineKind | kind | 枚举 | round | round / salient / cage | 复位 | S | M03/04/13,E08 |
| 负载支路/电阻 | loadBranch / loadResistance | type / R | 枚举 / pu | R / 1.60 | open、R、RL、RC / .3～5 | 步 | C | M09/E09 |
| 额定感/容支路电抗 | loadInductiveReactance / loadCapacitiveReactance | XL,b / XC,b | pu（幅值） | .4 / .4 | .0～1 / .01～1 | 步 | C | M09/E09 |
| 外部频率/线电压设定 | gridFrequency / gridLineVoltage | fg / Vg | Hz / pu | 50 / 1 | 45～55 / .8～1.2 | 预设 | C | M08/E10 |
| 电网初相/线路电抗 | gridInitialPhase / gridReactance | θg0 / Xg,b | rad / pu | 0 / .1 | −π～π / .05～.50 | 预设 | S | M08/E10 |
| 电网相位 | gridPhase | θg | rad | 0 | 连续，有限 | 只读 | O | M08/E10 |
| 机端/并网点相量电压 | terminalVoltage / gridVoltage | Vt / Vg | 相 RMS 复数，pu | 1∠0 / 1∠0（空载） | 机端模型域 / .80～1.20 pu 幅值 | 只读 | O | M03/08/09,E11 |
| 注入电流 | terminalCurrent | I | 相 RMS 复数，pu | 0（空载） | 模型域 | 只读 | O | M03/04/09/10,E11 |
| 机端有功/无功/视在功率 | activePower / reactivePower / apparentPower | P / Qe / abs(S) | MW / Mvar / MVA | 0 / 0 / 0 | P/Q 可正负 / S≥0 | 只读 | O | M07/E11 |
| 轴电磁功率及转矩 | electromagneticPower / electromagneticTorque | Pe / T_e | MW / N·m | 0 / 0 | 正负，模型域 | 只读 | O | M03/05,E11 |
| 功率因数/相位差 | powerFactor / voltageCurrentPhase | PF / ∠V−∠I | 1 / rad，可空 | 空 / 空 | [0,1] / ±π | 只读 | O | M07/E11 |
| 线 RMS/三相瞬时电量 | terminalLineRms / phaseVoltages / phaseCurrents | VLL / vABC / iABC | V / V / A，瞬时为三元组 | 6300 / θref 推导 / [0,0,0] | VLL≥0，瞬时受相量峰值约束 | 只读 | O | M07/E11 |
| 调速参考/调差/执行时间 | speedReference / governorDroop / gateTimeConstant | ωref / Rgov / Tg | pu / pu / s | 1 / .05 / .30 | .95～1.05 / .02～.10 / .10～2 | 步/预设/预设 | C/S/S | M11/E12 |
| 导叶开闭速率 | gateOpenRate / gateCloseRate | ropen / rclose | s⁻¹ | .25 / .25 | .05～1 | 预设 | S | M11/E12 |
| GOV PID 参数 | govKp / govKi / govKd / govTf | Kp / Ki / Kd / Tf | 1 / s⁻¹ / s / s | 2 / .4 / 0 / .1 | 0～10 / 0～2 / 0～.1 / .03～.5 | 预设 | S | M11/E12 |
| 调速积分/滤波速度 | govIntegral / governorFilteredSpeed | z / yf | s·pu / pu | 0 / 初速 | 积分有限 / 动态速度域 | 只读 | X | M11/E12 |
| 控制器模式 | governorMode / avrMode | govMode / avrMode | 枚举 | manual / manual | manual、droop、pid / manual、auto | 步 | C | M11/12,E12/E13 |
| AVR 参考/偏置 | voltageReference / fieldBias | Vref / ibias | pu | Vt0 / If0÷Ifb | Vref .7～1.2 / 按无扰约束 | 步/只读 | C/X | M12/E13 |
| AVR 增益、滤波/场时常 | avrGain / voltageFilterTime / fieldTime | Ka / Ta / Te | 1 / s / s | 10 / .10 / .20 | 1～50 / .03～.50 / .05～1 | 预设 | S | M12/E13 |
| 端电压滤波状态 | voltageMeasured | vmeas | pu | Vt0 | 非负、有限 | 只读 | X | M12/E13 |
| 同期阈值 | maxSyncPhase / maxSyncFrequency / maxSyncVoltage | θlim / flim / Vlim | ° / Hz / 1 | 10 / .10 / .05 | 教学预设 1～20 / .02～.5 / .01～.10 | 预设 | S | M14/E14 |
| 断路器请求/状态 | breakerCommand / breakerClosed | cmd / closed | 枚举 / bool | none / false | none、close、open / true、false | 步/只读 | C/X | M14/E14 |
| 相序设置 | sourcePhaseSequence / gridPhaseSequence | seqs / seqg | 枚举 | ABC / ABC | ABC、ACB（仅同期演示） | 预设 | S | M14/E14 |
| 相差/频差/相对电压差 | syncPhaseError / syncFrequencyError / syncVoltageError | Δθ / Δf / ΔV | rad / Hz / 1 | 同源时 0 | ±π / 模型域 / Vg>0 时定义 | 只读 | O | M14/E14 |
| 异步机定子、转子电阻 | inductionStatorR / inductionRotorR | R1 / R2′ | pu | .02 / .025 | .005～.15 | 复位 | S | M13/E15 |
| 异步机定子、转子漏抗及磁化电抗 | inductionStatorX / inductionRotorX / inductionMagnetizingX | X1 / X2′ / Xm | pu | .12 / .12 / 3 | .03～.5 / .03～.5 / .5～8 | 复位 | S | M13/E15 |
| 异步机转速给定 | inductionSpeedCommand | n_ind | rpm | 1530 | .90～1.10 倍 ns | 步 | C | M13/E15 |
| 同步速/滑差/转子频率/转子电流 | synchronousSpeed / slip / rotorFrequency / referredRotorCurrent | ns / s / fr / I2′ | rpm / 1 / Hz / 复数 RMS pu | 1500 / −.02 / 1 / 依电路 | 正值 / −.10～.10 / 0～.1fg / 模型域 | 只读 | O | M13/E15 |
| 感应机气隙功率/转子铜损/机械转换 | airGapPower / rotorCopperLoss / convertedPower | Pag / Pcu2 / Pconv | pu | −.735109 / .014702 / −.749811 | 正负 / 非负 / 正负 | 只读 | O | M13/E15 |
| 固定积分步长 | simulationStep | h | ms | 2 | 1、2（验收档） | 复位 | S | E16 |
| 整数步/模拟时间 | tick / simulatedTime | k / t | 整数 / s | 0 / 0 | k≥0 / t=k·h | 只读 | X/O | E16 |
| 播放倍率 | playbackSpeed | speed | 1 | 1 | .25～2（验收） | 步 | C | E16 |

## P02-T03 代码入口

`src/sim/contracts/parameters.ts` 的 `parameterSchema` 覆盖表中 119 个规范键。每项记录中文名称、符号、单位、类别、编辑权限、类型及适用的静态边界。相量采用 `{re, im}`，三相瞬时量按 ABC 顺序存为三元组。空值限于功率因数和电压电流相位差。L1 的导叶实际开度和相对流量按代数输出使用，动态场景按状态使用。

- `parameterDefaults()` 提供同步机输入默认值，`parameterDefaults('cage')` 使用 2 对极和 1530 rpm。平衡相关的偏置、参考值和派生读数由模型初始化，表中示例数值用于核验。修改基准后应按新场景重算相关读数。
- P09-T01 的 `cageScene` 指定 `machineKind=cage`、`connectionMode=grid`。机端有功与无功按字典输出 MW、Mvar，气隙功率、转子铜损及机械转换功率为 pu。代数结果中的 `statorCopperLoss` 与 `magnetizingReactivePower` 为 pu，`powerDirection` 为机端有功的符号。
- `validateParameters(patch, options)` 接受局部输入和已校验的 `current` 场景值。默认 `reset` 允许初始化全部输入，`preset` 允许预设和步控制，`step` 限于步控制，`readonly` 校验状态与输出。成功返回冻结的局部候选，失败返回键与原因。数值字符串由表单在提交前解析。
- `level: 'L3'` 启用动态边界，`syncDemo: true` 允许反相序演示。转速域按当前极对数、频率、拓扑和负载支路求取。平衡可行性、拓扑切换及模型运行域交由相应模型判定。
- 时钟复用字典中的步长和倍率。步长固定为 1 或 2 ms，改变步长按新场景初始化处理。倍率可在 [.25,2] 内修改，运行时按分段墙钟积分推进，模拟时间从整数 tick 计算得到。

导出中 `Q` 用于水路符号时特指流量，电气量使用键 `reactivePower` 或符号 `Qe`。导入采用 `schemaVersion` 和模型版本解析单位，禁用无单位的隐式转换。字典默认值对应各实验的独立初值，跨场景恢复时重新检验联立约束。
