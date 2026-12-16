# 06 参数依赖与数据流

读取[参数字典](05-PARAMETER_DICTIONARY.md)中 E 编号获取影响。直接指同一步公式或状态导数。间接指后续计算、趋势或闭环。孤网和并网栏以动态版本为准。MVP 恒速台由速度给定覆盖动力学。

| 关系 | 字典参数与直接影响 | 间接影响 | 孤网 | 并网 | 暂态 → 稳态 |
| --- | --- | --- | --- | --- | --- |
| E01 | Sb/Vb/fb → 相电压、电流、阻抗基准 → SI 输出。基准读数供换算 | 所有功率、损耗、历史 | 更新后重建工况 | 与网侧基准匹配 | 复位，按统一基准重算 |
| E02 | p、ωmb/Tb、n → 相角及 f，p/fg → ns | EMF、转矩基准、滑差 | p、n 共同决定 f | fg 决定同步速度 | p 复位，n 在积分中连续 |
| E03 | ρ/g/Hb/Qb/Hn/Tw、u → q/Q/Ht/Ph | Pm、Tm、速度/功角 | 同时影响可供负荷和频率 | 改可发 P | L1 代数，L3 q 滞后及可能反调 |
| E04 | u_cmd/ubias → u → Q | Ph、Pm、P 和 f/δ | 手动开度影响平衡 | 影响有功 | 限速后新平衡 |
| E05 | η/Ph、演示扭矩 → Pm/Tm | 动能、转速、功角 | 定负荷时改变频率平衡 | 改 P、δ，频率最终回网值 | 净扭矩先改变加速度 |
| E06 | Hj/J/D、n_cmd、θm、ωpu、Pm/Pe → 角速/Ek/δ | 相位、f、EMF、控制误差 | 负荷改变 f | δ 动态与稳定性 | 有扭矩失衡才加速；满足功率平衡后速度稳定 |
| E07 | If,cmd/If/N/kw/Φb → Φ、E | V/I、P/Q、AVR 反馈 | 主要改电压，也影响负荷 P | 主要改无功和机端电压 | 手动包络代数，AVR 受滞后和限幅 |
| E08 | kind/Ra/Xs/Xd/Xq → 电路解/功角曲线 | 铜损、Q 与峰值位置 | 圆转子 R–L/C | 圆转子或凸极 | 结构变更复位，代数重算 |
| E09 | mode/branch/R/XL/XC → ZL 或拓扑 → I/V | Pe 与频率、端电压 | 负荷真实反馈至转子 | 并网实验的本地负荷已打开 | 步边界跳变，慢状态随后变化 |
| E10 | Vg/fg/θg0/Xg/θg → 电网相位、Vt、网侧注入 | δ、控制支路 | 断开时只进同期仪表 | fg 锚定同步速度，串抗改变 Vt | 网边界由场景配置，机组经振荡收敛 |
| E11 | Vt, I 等 → P/Q/S、PF、波形/相量；Pe/T_e → M05 | P/Q 因果、速度、电压反馈 | 端电压由负载与内源决定 | 区分端口与远端母线 | 相量可随拓扑跳变，机械状态连续 |
| E12 | ωref/Rgov/Tg/速率/PID/状态/模式 → u | Q、f、Pe；网侧 P | 调差有静差，PID 可恢复 | 采用调差，功率由平衡决定 | 延时、限幅和抗积分饱和 |
| E13 | AVR 模式/Vref/Ka/Ta/Te/vmeas/ibias → If | Φ、E、V/Q | 调节 V | 电压与 Q 交叉调整 | 闭环带滞后，比例模式可有静差 |
| E14 | 阈值/请求/状态/相序 ↔ Δθ/Δf/ΔV 的同期校核 → 拓扑 | 并网 P/Q、失步诊断 | 检查不通过保持开路 | 检查通过后用电网代数式 | 物理状态连续，瞬时量仅作相量包络 |
| E15 | 异步机 R/X、n_ind、fg/p → ns/s、I2′/fr、Pag/Pcu2/Pconv | P/Q、工况标识 | P09 异步机采用固定电网 | 近同步转速扫过电动/发电 | 准稳态逐点重算 |
| E16 | h/k/t/speed → RK4 时刻、消息、导出 | 仪表与动画一致 | 相同调度 | 相同调度 | 倍速改变墙钟推进，物理 dt 固定 |

## 参数依赖图

```mermaid
flowchart LR
  H["净水头 / 导叶"] --> Water["q, Q, Ht, Ph"]
  Water --> Shaft["Pm, Tm"]
  Shaft --> RotorNext["转子下一状态"]
  RotorNow["转子当前状态"] --> Angle["频率 / 连续相角"]
  Field["励磁 / 磁通"] --> E["内部 EMF"]
  Angle --> E
  E --> Solve["电网或负载代数解"]
  Angle --> Solve
  Grid["拓扑 / ZL / 电网基准"] --> Solve
  Solve --> Torque["Pe / 电磁转矩"]
  Torque --> RotorNext
  Solve --> Meter["P / Q / S / 波形"]
```

## 能量传递

```mermaid
flowchart LR
   W["水力 ρgHtQ"] --> Mech["轴功率 ηPh"]
   W --> HL["水轮效率损失"]
   Mech --> Store["转子动能变化及等效阻尼功率"]
   Mech --> EM["电磁功率 Pe"]
   EM --> Cu["定子铜损"]
   EM --> Term["机端有功"]
   Term --> Net["负载或强电网"]
   Term -. "Q 为无功交换" .-> Net
```

当转子释放动能时，动能变化项为负。电网串联电抗的无功消耗单列，理想线抗有功损耗为零。MVP 恒速台中的机械输入用于满足 (P_e)，水轮机计算使用独立可用功率。

## 控制闭环

```mermaid
flowchart LR
  Wref["ωref − ωpu"] --> GOV["GOV / 导叶伺服"]
  GOV --> Hydro["水柱与水轮机"]
  Hydro --> Rotor["转动状态"]
  Rotor --> Wref
  Vref["Vref − vmeas"] --> AVR["AVR / 场电流限制"]
  AVR --> Exc["磁通与 EMF"]
  Exc --> Net["相量网络"]
  Net --> Measure["电压测量滤波"]
  Measure --> Vref
  Rotor --> Net
  Net --> Rotor
```

闭环跨状态导数。给定一组子阶段状态，M01/M06、拓扑代数解、功率、导数依次求出。执行器饱和及保护作为状态边界处理。固定点求解仅用于初始化或将来明确声明的代数网络块。

## 运行数据

```mermaid
flowchart LR
  User["控件动作"] --> Check["字典校验 / 命令编号"]
  Check --> Queue["按 tick 和 seq 提交"]
  Queue --> Solve["Worker 积分、事件、代数解"]
  Solve --> Snap["版本化只读快照"]
  Solve --> Hist["环形历史及事件"]
  Snap --> View["SVG / 仪表 / 波形"]
  Hist --> View
  Hist --> Save["记录和导出"]
```

仅由物理层计算电气量。表现层进行显式显示单位转换、角度包络插值、图表抽样。定义取整不参与求解或同期比较。
