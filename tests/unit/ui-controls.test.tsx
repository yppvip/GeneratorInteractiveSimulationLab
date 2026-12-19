import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { Metric } from '../../src/ui/Metric';
import { ParameterField, validateParameterInput } from '../../src/ui/ParameterField';
import { SimulationToolbar, type SimulationStatus } from '../../src/ui/SimulationToolbar';

const headRange = { min: 0, max: 80, unit: 'm' };

test.each(['0', '80', '45.125', '4.5e1'])('允许范围内的精确数值 %s', input => {
  expect(validateParameterInput(input, headRange)).toBeNull();
});

test.each(['', ' ', 'NaN', 'Infinity', '1e309', '0x10', '3m', '1.2.3'])('拒绝非有限十进制输入 %s', input => {
  expect(validateParameterInput(input, headRange)).toBe('请输入有限数值。');
});

test.each(['-0.01', '80.01'])('越界输入 %s 返回带单位的范围', input => {
  expect(validateParameterInput(input, headRange)).toBe('允许范围为 0～80 m。');
});

test('整数参数和负数范围遵循调用方约定', () => {
  const polePairsRange = { min: 1, max: 40, unit: '个', integer: true };
  expect(validateParameterInput('12', polePairsRange)).toBeNull();
  expect(validateParameterInput('12.5', polePairsRange)).toBe('请输入整数。');
  expect(validateParameterInput('-1.5', { min: -1.5, max: 1.5, unit: 'pu' })).toBeNull();
});

test('字段带标签、正确的数值约束、单位及描述', () => {
  const html = renderToStaticMarkup(
    <ParameterField
      label="机组极对数" unit="个" value={12} min={1} max={40} integer disabled
      description="改变结构参数需要复位。" onCommit={vi.fn()}
    />,
  );
  expect(html).toMatch(/<label for="([^"]+)">机组极对数<\/label>/);
  expect(html).toContain('type="number"');
  expect(html).toContain('min="1" max="40" step="1" disabled=""');
  expect(html).toContain('value="12"');
  expect(html).toContain('aria-describedby=');
  expect(html).toContain('范围 1～40 个，整数');
  expect(html).toContain('改变结构参数需要复位。');
});

test('仪表保留零值、负号和单位，显示精度仅用于读数', () => {
  const html = renderToStaticMarkup(
    <>
      <Metric label="有功功率" value={0} unit="MW" />
      <Metric label="无功功率" value={-1.23456} unit="Mvar" precision={2} />
    </>,
  );
  expect(html).toContain('0.000');
  expect(html).toContain('MW');
  expect(html).toContain('-1.23');
  expect(html).toContain('Mvar');
  expect(html).not.toContain('aria-live');
  expect(html).not.toContain('role="status"');
});

test('仪表显式呈现空值及其原因，防止非有限读数泄漏', () => {
  const html = renderToStaticMarkup(
    <>
      <Metric label="功率因数" value={null} unit="1" reason="开路时未定义" />
      <Metric label="频率" value={Infinity} unit="Hz" />
      <Metric label="电流" value={NaN} unit="A" />
    </>,
  );
  expect(html.match(/>—</g)).toHaveLength(3);
  expect(html).toContain('开路时未定义');
  expect(html).toContain('数值无效');
  expect(html).not.toContain('Infinity');
  expect(html).not.toContain('NaN');
});

test.each<{
  status: SimulationStatus;
  command: string;
  disabled: string[];
}>([
  { status: 'loading', command: '播放', disabled: ['播放', '单步', '复位'] },
  { status: 'ready', command: '播放', disabled: [] },
  { status: 'running', command: '暂停', disabled: ['单步'] },
  { status: 'paused', command: '播放', disabled: [] },
  { status: 'faulted', command: '播放', disabled: ['播放', '单步'] },
])('工具栏遵循 $status 状态提供的操作', ({ status, command, disabled }) => {
  const html = renderToStaticMarkup(
    <SimulationToolbar
      status={status} simulatedTime={0.002} playbackSpeed={1}
      onPlay={vi.fn()} onPause={vi.fn()} onStep={vi.fn()} onReset={vi.fn()} onSpeedChange={vi.fn()}
    />,
  );
  expect(html).toContain('aria-label="仿真工具栏"');
  expect(html).toContain(`>${command}</button>`);
  for (const label of [command, '单步', '复位']) {
    const button = html.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0];
    expect(Boolean(button?.includes('disabled=""'))).toBe(disabled.includes(label));
  }
  expect(html).toContain('t = 0.002 s');
  expect(html).toContain('value="0.25"');
  expect(html).toContain('value="2"');
  expect(html).toContain('value="1" selected=""');
  const select = html.match(/<select[^>]*>/)?.[0];
  expect(Boolean(select?.includes('disabled=""'))).toBe(status === 'loading' || status === 'faulted');
});
