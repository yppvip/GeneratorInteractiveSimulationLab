import { useState } from 'react';
import type { ModelFrame } from '../../sim/contracts/model';
import { radiansToDegrees, wrapAngle } from '../../sim/math/perUnit';
import { MagneticLayers } from '../sync/MagneticScene';
import './section.css';

export function SectionView({ frame }: { frame: ModelFrame }) {
  const { data, point, tick } = frame;
  const [focus, setFocus] = useState('导叶');
  const angle = wrapAngle(data.rotorAngle!);
  const opening = data.gateOpening!;
  const parts = [
    { name: '导叶', reading: `开度 ${(opening * 100).toFixed(2)}% · 流量 ${data.flow!.toFixed(3)} m³/s` },
    { name: '转轮', reading: `有效水头 ${data.turbineHead!.toFixed(3)} m · 水力功率 ${data.hydraulicPower!.toFixed(3)} MW` },
    { name: '主轴', reading: `转速 ${data.shaftSpeed!.toFixed(3)} rpm · 动能 ${data.kineticEnergy!.toFixed(3)} MJ` },
    { name: '磁场', reading: `场电流 ${data.fieldCurrent!.toFixed(3)} A · 每极磁通 ${data.poleFlux!.toFixed(6)} Wb` },
  ];
  const highlight = (name: string) => focus === name ? '#db8219' : '#526e7d';
  return (
    <section className="control-panel section-view" aria-label="水轮发电机剖面" data-tick={tick}>
      <h2>水轮发电机剖面</h2>
      <div className="section-parts" role="group" aria-label="聚焦部件">
        {parts.map(({ name }) => (
          <button key={name} aria-pressed={focus === name} onClick={() => setFocus(name)}>{name}</button>
        ))}
      </div>
      <div className="section-diagrams">
        <svg viewBox="0 0 222 312" role="img" aria-label="水轮机纵剖面">
          <g stroke="#78929e" strokeWidth="2" strokeLinejoin="round">
            <path d="M8 166H65Q90 140 124 140T184 166H208V224H174L184 302H66L76 224H8"
              fill="#d1edf6" />
            <path d="M56 302L67 231H8M8 159H62Q90 133 124 133T187 159H215V231H183L194 302"
              fill="none" strokeWidth="5" />
            <path d="M38 116H210V133H38Z M52 35H196V116H52Z" fill="#dce8ee" />
            <path d="M61 44H187V106H61Z" fill="#fff" />
            <path d="M61 49H78V101H61Z M170 49H187V101H170Z" fill="#188680" />
            <path d="M83 52H165V98H83Z" fill="#acbec7" />
          </g>
          <g fill={highlight('主轴')} stroke="#365464">
            <rect x="115" y="31" width="18" height="171" rx="3" />
            <rect x="95" y="116" width="58" height="17" rx="2" />
            <path className="shaft-mark" d="M124 136V172" stroke="#fff" strokeWidth="4"
              transform={`translate(${7 * Math.sin(angle)} 0)`} />
          </g>
          <g fill={highlight('导叶')}>
            {[59, 189].map(x => (
              <g key={x} transform={`translate(${x} 195) rotate(${(x < 124 ? 1 : -1) * (1 - opening) * 90})`}>
                <rect x="-27" y="-5" width="54" height="10" rx="5" />
                <circle r="3" fill="#fff" />
              </g>
            ))}
          </g>
          <g fill={highlight('转轮')} stroke="#365464" strokeWidth="1.5">
            <path d="M79 171H169L157 185H91Z M98 215H150L146 224H102Z" />
            <path className="runner-static" d="M94 185H104L96 215H86Z M119 185H129L121 215H111Z M144 185H154L146 215H136Z" />
            <g className="runner-blades">
              {[0, 1, 2, 3, 4, 5].map(i => {
                const phase = angle + i * Math.PI / 3;
                return <path key={i} opacity={0.7 + 0.3 * Math.cos(phase)}
                  transform={`translate(${124 + 30 * Math.sin(phase)} 185)`} d="M-5 0H5Q12 14 1 30H-8Q2 14 -5 0Z" />;
              })}
            </g>
          </g>
          {data.flow! > 0 && <path className="section-water" d="M8 181H42Q85 181 85 223L91 301"
            stroke="#097d9b" fill="none" strokeWidth="5" strokeLinecap="round" strokeDasharray="2 17"
            strokeDashoffset={-point.time * data.flow! * 5} />}
          <g className="section-labels">
            <text x="124" y="21" textAnchor="middle">发电机</text>
            <text x="8" y="151">进水</text>
            <text x="124" y="269" textAnchor="middle">尾水</text>
          </g>
        </svg>
        <svg viewBox="0 0 218 312" role="img" aria-label="发电机横剖面">
          <g transform="translate(109 116) scale(.63)">
            <circle r="154" stroke={highlight('磁场')} strokeWidth="4" fill="none" />
            <MagneticLayers frame={frame} />
          </g>
          <g className="section-labels" textAnchor="middle">
            <text x="109" y="234">定子绕组 · 转子磁极</text>
            <text x="109" y="259">{radiansToDegrees(angle).toFixed(2)}° 机械角</text>
            <text x="109" y="284">{data.machineFrequency!.toFixed(3)} Hz</text>
          </g>
        </svg>
      </div>
      <p className="section-reading">{parts.find(part => part.name === focus)!.reading}</p>
    </section>
  );
}
