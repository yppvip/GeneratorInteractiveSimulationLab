import type { ModelFrame } from '../../sim/contracts/model';
import { magnitude } from '../../sim/math/complex';
import { electricalToMechanical, radiansToDegrees, wrapAngle } from '../../sim/math/perUnit';

const slowMotion = 25;
const bars = Array.from({ length: 18 }, (_, i) => i * 20);

export function SlipScene({ frame }: { frame: ModelFrame }) {
  const { data, point, tick } = frame;
  const poles = point.context.inputs.polePairs! * 2;
  const field = electricalToMechanical(data.gridPhase!, poles / 2);
  const rotor = data.rotorAngle!;
  const angle = (rad: number) => radiansToDegrees(wrapAngle(rad / slowMotion));
  const relative = data.shaftSpeed! - data.synchronousSpeed!;
  const direction = Math.sign(relative);
  const motion = direction === 0 ? '同步 · 相对静止' : direction > 0 ? '转子超前 · 顺时针' : '转子滞后 · 逆时针';
  const rotorCurrent = magnitude(data.referredRotorCurrent!);
  return (
    <section className="lab-visual slip-scene" aria-label="旋转场与转子" data-tick={tick} data-direction={direction}>
      <h2>旋转场与转子</h2>
      <svg viewBox="0 0 360 320" role="img" aria-label={`转子相对磁场，${motion}`}>
        <g transform="translate(180 160)">
          <circle r="145" fill="#dbe6eb" stroke="#8ba3af" strokeWidth="2" />
          <circle r="133" fill="#fff" stroke="#adc0ca" />
          <g className="slip-field" transform={`rotate(${angle(field)})`}>
            {Array.from({ length: poles }, (_, i) => (
              <g key={i} transform={`rotate(${i * 360 / poles})`}>
                <path d="M-61 -103A120 120 0 0 1 61 -103" stroke={i % 2 ? '#3d66aa' : '#b34430'}
                  fill="none" strokeWidth="20" strokeLinecap="round" />
                <text y="-115" textAnchor="middle" fill="white" fontWeight="bold">{i % 2 ? 'S' : 'N'}</text>
              </g>
            ))}
            <path d="M0 -145L-7 -133H7Z" fill="#b34430" />
          </g>
          <circle r="94" fill="#f4f9fb" stroke="#9fb4bf" strokeDasharray="4 4" />
          <g className="slip-rotor" transform={`rotate(${angle(rotor)})`}>
            <circle r="78" fill="#304d5e" stroke="#173b4a" strokeWidth="2" />
            <circle r="54" fill="#426477" />
            {bars.map(degrees => (
              <g key={degrees} transform={`rotate(${degrees})`}>
                <rect x="-5" y="-74" width="10" height="18" rx="4" fill="#a2b6c0" />
                {rotorCurrent > 0 && <rect className="rotor-current" x="-5" y="-74" width="10" height="18" rx="4"
                  fill="#ffb541" opacity={Math.min(1, rotorCurrent)} />}
              </g>
            ))}
            <path d="M0 0V-86" stroke="#f8fcff" strokeWidth="4" />
            <path d="M0 -92L-7 -81H7Z" fill="#173b4a" />
            <circle r="12" fill="#f8fcff" stroke="#18394a" strokeWidth="3" />
          </g>
          {direction !== 0 && <g className="slip-direction" transform={direction < 0 ? 'scale(-1 1)' : undefined}>
            <path d="M95 105A142 142 0 0 1 -95 105" fill="none" stroke="#00796f" strokeWidth="4" />
            <path d="M-104 96L-96 114L-85 102Z" fill="#00796f" />
          </g>}
        </g>
      </svg>
      <p className="slip-motion">{motion}</p>
      <p>相对转速 {relative.toFixed(3)} rpm · 动画慢放 1/{slowMotion}</p>
      <p>红蓝为磁极，橙色亮度表示转子条电流强度。</p>
    </section>
  );
}
