interface MetricProps {
  label: string;
  value: number | null;
  unit: string;
  precision?: number;
  reason?: string;
}

export function Metric({ label, value, unit, precision = 3, reason }: MetricProps) {
  const valid = value !== null && Number.isFinite(value);

  return (
    <dl className="metric">
      <dt>{label}</dt>
      <dd>
        {valid
          ? <span className="metric-value">{value.toFixed(precision)}</span>
          : <span className="metric-value" aria-hidden="true">—</span>}
        <span className="control-unit">{unit}</span>
      </dd>
      {!valid && <dd className="control-hint">{reason ?? (value === null ? '暂无读数' : '数值无效')}</dd>}
    </dl>
  );
}
