import type { ModelFrame } from '../../sim/contracts/model';
import { parameterSchema } from '../../sim/contracts/parameters';
import { magnitude } from '../../sim/math/complex';
import './excitation-diagram.css';

export function fieldCommandAmps(frame: ModelFrame) {
  return Number(frame.point.algebraic.fieldCommandPu) * parameterSchema.fieldCurrentBase.defaultValue;
}

function Winding({ field = false }: { field?: boolean }) {
  return (
    <svg className="brushless-symbol" viewBox="0 0 120 40" aria-hidden="true">
      {field && <path d="M14 14H106V26H14Z" fill="#9aadb6" />}
      <g stroke="currentColor" strokeWidth="3" fill="none">
        {[-1, 0, 1].map(i => (
          <path key={i} transform={`translate(${i * 34} 0)`}
            d="M46 20V10a5 5 0 0 1 10 0v20a5 5 0 0 0 10 0V10a5 5 0 0 1 10 0v10" />
        ))}
      </g>
    </svg>
  );
}

function BrushlessSupply({ frame }: { frame: ModelFrame }) {
  const { data, point: { context: { inputs, discrete } } } = frame;
  const destination = discrete.closed ? '接入电网' : inputs.loadBranch === 'open' ? '机端开路' : '连接负载';
  return (
    <figure className="brushless-supply" aria-label="无刷励磁供电路径">
      <figcaption>无刷励磁供电路径</figcaption>
      <div className="brushless-poles">
        <Winding field />
        <b>交流励磁机定子 · 固定</b>
        <p>直流励磁绕组建立静止磁场</p>
      </div>
      <div className="brushless-armature">
        <Winding />
        <b>励磁机转子</b>
        <p>绕组在磁场中旋转，感应出交流电</p>
      </div>
      <div className="brushless-bridge">
        <svg className="brushless-symbol" viewBox="0 0 120 40" aria-hidden="true">
          <path d="M5 20H47M73 20H115M73 6V34" fill="none" stroke="currentColor" strokeWidth="3" />
          <path d="M47 6L72 20L47 34Z" fill="currentColor" />
        </svg>
        <b>旋转整流器</b>
        <p>二极管将交流变为直流</p>
      </div>
      <div className="brushless-field">
        <Winding field />
        <b>主发电机转子</b>
        <p>直流流过励磁绕组，磁极随轴旋转</p>
      </div>
      <div className="brushless-output">
        <Winding />
        <b>主发电机定子 · 固定</b>
        <p>绕组感应出三相电压 · {destination}</p>
      </div>
      <p className="brushless-shaft">水轮机驱动共用主轴 · {data.shaftSpeed!.toFixed(3)} rpm</p>
    </figure>
  );
}

export function ExcitationDiagram({ frame, faulted }: { frame: ModelFrame; faulted: boolean }) {
  const { data, point: { algebraic, context: { inputs, discrete } } } = frame;
  const automatic = inputs.avrMode === 'auto';
  const reference = automatic ? inputs.voltageReference ?? Number(discrete.voltageReference) : undefined;
  const limit = Number(algebraic.fieldLimit);
  return (
    <details className="control-panel excitation-diagram" data-tick={frame.tick}>
      <summary>无刷励磁结构与控制 · {automatic ? '自动 AVR' : '手动'}{faulted && ' · 最后有效读数'}</summary>
      <BrushlessSupply frame={frame} />
      <section aria-label="励磁控制信号" className="excitation-signals">
        <h3>主转子励磁与机端电压</h3>
        <p>{automatic
          ? 'AVR 根据电压偏差调节励磁机定子的直流电流，间接改变主转子场电流。'
          : '手动给定主转子场电流，机端电压不参与调节。'}</p>
        <ol>
          <li>
            <b>主转子电流指令{limit > 0 ? ' · 上限' : limit < 0 ? ' · 下限' : ''}</b>
            <span data-reading="command">{fieldCommandAmps(frame).toFixed(3)} A</span>
          </li>
          <li>
            <b>实际场电流 I<sub>f</sub></b>
            <span data-reading="current">{data.fieldCurrent!.toFixed(3)} A</span>
          </li>
          <li>
            <b>每极磁通 Φ</b>
            <span data-reading="flux">{data.poleFlux!.toFixed(6)} Wb</span>
          </li>
          <li>
            <b>内部电势 |E|</b>
            <span data-reading="emf">{magnitude(data.internalEmf!).toFixed(6)} pu</span>
          </li>
          <li>
            <b>机端线电压</b>
            <span data-reading="terminal">{data.terminalLineRms!.toFixed(1)} V</span>
          </li>
        </ol>
        {reference !== undefined && <p className="excitation-feedback">
          机端电压 → 滤波测量 <b data-reading="measured">{data.voltageMeasured!.toFixed(6)} pu</b>
          {' → '}与参考 <b data-reading="reference">{reference.toFixed(6)} pu</b> 比较
          {' → '}偏差 <b data-reading="error">{(reference - data.voltageMeasured!).toFixed(6)} pu</b>
          {' → '}AVR → 电流指令
        </p>}
      </section>
      <p className="excitation-note">
        图示为一种无刷励磁结构。主转子电流按 {inputs.fieldTime!.toFixed(2)} s 时间常数跟随指令。
        仿真未单独计算励磁机和整流器的电流。
      </p>
    </details>
  );
}
