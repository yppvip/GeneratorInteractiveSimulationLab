import type { ModelFrame } from '../sim/contracts/model';
import './energy-flow.css';

interface Link {
  id: string;
  from: string;
  to: string;
  value: number;
  branch?: boolean;
  precision?: number;
}

function powerLinks({ data, point }: ModelFrame): Link[] {
  const { inputs, discrete } = point.context;
  const hydraulic = data.hydraulicPower!;
  const standalone = data.electromagneticPower === undefined;
  const extra = discrete.closed ? inputs.demoDriveTorque! * data.rotorSpeedPu! * inputs.basePower! : 0;
  const turbine = data.mechanicalPower! - extra;
  const precision = standalone ? 7 : 6;
  const links: Link[] = [
    { id: 'hydraulic', from: '水流', to: '水轮', value: hydraulic },
    { id: 'water-loss', from: '水轮', to: '水力损失', value: hydraulic - turbine, branch: true, precision },
  ];
  if (discrete.closed) {
    links.push({ id: 'extra', from: '附加驱动', to: '主轴', value: extra, branch: true });
  }
  links.push({ id: 'shaft', from: '水轮', to: '主轴', value: turbine, precision });
  if (standalone) return links;

  const sink = discrete.closed ? '电网' : '负载';
  return links.concat([
    { id: 'kinetic', from: '主轴', to: '转子动能', value: Number(point.algebraic.acceleratingPowerPu) * inputs.basePower!, branch: true },
    { id: 'damping', from: '主轴', to: '阻尼', value: Number(point.algebraic.dampingPower), branch: true },
    { id: 'electromagnetic', from: '主轴', to: '定子', value: data.electromagneticPower },
    { id: 'copper', from: '定子', to: '铜损', value: Number(point.algebraic.copperLoss), branch: true },
    { id: 'active', from: '机端', to: sink, value: data.activePower! },
    { id: 'reactive', from: '机端', to: sink, value: data.reactivePower!, branch: true },
  ]);
}

function PowerLink({ link, time }: { link: Link; time: number }) {
  const { id, from, to, value, branch, precision = 6 } = link;
  const rounded = Number(value.toFixed(precision));
  const direction = Math.sign(rounded);
  const reactive = id === 'reactive';
  const unit = reactive ? 'Mvar' : 'MW';
  const reading = (direction > 0 ? '+' : '') + rounded.toFixed(precision);
  return (
    <li className={branch ? 'energy-branch' : 'energy-main'} data-flow={id} data-direction={direction}
      data-value={value} aria-label={`${from} 至 ${to} ${reading} ${unit}`}>
      <span>{from}</span>
      <svg viewBox="0 0 72 16" aria-hidden="true">
        <g transform={direction < 0 ? 'rotate(180 36 8)' : undefined}>
          <path d="M2 8H62" stroke="currentColor" strokeWidth="2" strokeDasharray={reactive ? '4 4' : undefined} />
          {direction !== 0 && <>
            <path className="energy-pulse" d="M2 8H62" stroke="currentColor" strokeWidth="5" strokeLinecap="round"
              strokeDasharray="1 15" strokeDashoffset={-time * 36} />
            <path d="M60 2L71 8L60 14Z" fill="currentColor" />
          </>}
        </g>
      </svg>
      <span>{to}</span>
      <span className="energy-value">{reading} {unit}</span>
    </li>
  );
}

export function EnergyFlow({ frame }: { frame: ModelFrame }) {
  return (
    <section className="control-panel energy-flow" aria-label="能量流" data-tick={frame.tick}>
      <h2>能量流</h2>
      <ul>
        {powerLinks(frame).map(link => <PowerLink key={link.id} link={link} time={frame.point.time} />)}
      </ul>
      <p>正值沿左至右传递，负值反向。{frame.data.electromagneticPower !== undefined && '虚线表示无功交换。'}</p>
    </section>
  );
}
