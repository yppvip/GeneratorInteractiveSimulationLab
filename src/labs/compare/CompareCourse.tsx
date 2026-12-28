import { useState } from 'react';
import { compareBase, type CompareSession } from '../../application/compareSession';
import course from '../../presets/compare-generators.json';
import type { ModelFrame } from '../../sim/contracts/model';
import { magnitude } from '../../sim/math/complex';

type View = ReturnType<CompareSession['getSnapshot']>;
const seconds = course.observationTick * compareBase.simulationStep / 1000;

function PowerChart({ sync, cage }: { sync: ModelFrame; cage: ModelFrame }) {
  const rows = [
    { label: '有功 P', unit: 'MW', values: [sync.data.activePower!, cage.data.activePower!] },
    { label: '无功 Q', unit: 'Mvar', values: [sync.data.reactivePower!, cage.data.reactivePower!] },
  ];
  const limit = Math.ceil(Math.max(compareBase.basePower, ...rows.flatMap(row => row.values.map(Math.abs))));
  return (
    <figure className="compare-chart" aria-label="机端功率对照" data-tick={sync.tick}>
      <figcaption>机端功率 · 刻度 ±{limit} · 左侧吸收，右侧送出</figcaption>
      {rows.map(({ label, unit, values }) => (
        <div key={label} className="compare-power">
          <h3>{label} ({unit})</h3>
          {values.map((value, i) => (
            <div className="compare-bar" key={i}>
              <span>{i === 0 ? '同步机' : '异步机'}</span>
              <div className="compare-axis" aria-hidden="true">
                <div style={{ left: value < 0 ? 50 + 50 * value / limit + '%' : '50%', width: 50 * Math.abs(value) / limit + '%' }} />
              </div>
              <output>{value.toFixed(3)}</output>
            </div>
          ))}
        </div>
      ))}
    </figure>
  );
}

export function CompareCourse({ session, view }: { session: CompareSession; view: View }) {
  const [open, setOpen] = useState(false);
  const { lesson, busy, clock, aligned, error } = view;
  const sync = view.sync.current!.frame!;
  const cage = view.cage.current!.frame!;
  const running = clock.status === 'running';
  const result = lesson?.stage === 'result';
  return (
    <details className="control-panel compare-course" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>对比课程 · 转子励磁与无功需求</summary>
      {open && <>
        <p><strong>预测</strong> 鼠笼转子达到同步速时，转子电流和机端无功会同时归零吗？</p>
        <p><strong>操作</strong> 每组复位双机，在 tick 0 施加设定，运行到 {seconds} s 后暂停。先比较前三组，再对照后两组。</p>
        <div className="compare-samples" role="group" aria-label="固定样例">
          {course.samples.map(sample => (
            <button key={sample.name} disabled={busy || running || !!error}
              aria-pressed={result && lesson.sample === sample} onClick={() => session.runSample(sample)}>
              {sample.name} · {sample.fieldCurrentCommand} A / {sample.inductionSpeedCommand} rpm
            </button>
          ))}
        </div>
        <p role="status" className="compare-result">
          {lesson && (result ? lesson.sample.name + ' · 已暂停于 tick ' + sync.tick : '正在运行样例')}
        </p>
        {aligned && <>
          <PowerChart sync={sync} cage={cage} />
          <p className="compare-excitation">
            同步机实际励磁 {sync.data.fieldCurrent!.toFixed(3)} A · 鼠笼机折算转子电流 {magnitude(cage.data.referredRotorCurrent!).toFixed(6)} pu ·
            磁化支路吸收 {(Number(cage.point.algebraic.magnetizingReactivePower) * compareBase.basePower).toFixed(3)} Mvar
          </p>
        </>}
        <details>
          <summary>查看解释与应用范围</summary>
          <p>同步机由转子直流励磁建立磁场。对照后两组的机端 Q，观察增大励磁如何改变无功交换。水轮同步机并网运行时可利用励磁调节无功。</p>
          <p>鼠笼转子靠相对运动感应电流。同步点转子电流为零，定子仍从电网吸收磁化无功并消耗有功。略高于同步速时，发出的功率须先覆盖定子铜损。</p>
          <p>鼠笼机样例适用于强网直连、给定转速的稳态对照。滑差范围为 ±10%，独立供电、自励和变流器控制超出本模型范围。</p>
        </details>
      </>}
    </details>
  );
}
