import { useId, useState } from 'react';

interface ParameterFieldProps {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  integer?: boolean;
  disabled?: boolean;
  description?: string;
  onCommit: (value: number) => void;
}

export function validateParameterInput(
  input: string,
  { min, max, unit, integer }: Pick<ParameterFieldProps, 'min' | 'max' | 'unit' | 'integer'>,
): string | null {
  const value = Number(input);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input.trim()) || !Number.isFinite(value)) {
    return '请输入有限数值。';
  }
  if (integer && !Number.isInteger(value)) return '请输入整数。';
  if (value < min || value > max) return `允许范围为 ${min}～${max} ${unit}。`;
  return null;
}

export function ParameterField({
  label, unit, value, min, max, integer, disabled, description, onCommit,
}: ParameterFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const error = draft === null ? null : validateParameterInput(draft, { min, max, unit, integer });

  function commit() {
    if (draft === null || error || disabled) return;
    const nextValue = Number(draft);
    setDraft(null);
    if (nextValue !== value) onCommit(nextValue);
  }

  return (
    <div className="parameter-field">
      <label htmlFor={id}>{label}</label>
      <div className="parameter-input">
        <input
          id={id}
          type="number"
          inputMode={integer ? 'numeric' : 'decimal'}
          min={min}
          max={max}
          step={integer ? 1 : 'any'}
          disabled={disabled}
          value={draft ?? String(value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-range${description ? ` ${id}-description` : ''}${error ? ` ${id}-error` : ''}`}
          onChange={event => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setDraft(null);
            }
          }}
        />
        <span className="control-unit" aria-hidden="true">{unit}</span>
      </div>
      <p className="control-hint" id={`${id}-range`}>范围 {min}～{max} {unit}{integer ? '，整数' : ''}</p>
      {description && <p className="control-hint" id={`${id}-description`}>{description}</p>}
      <p className="control-error" id={`${id}-error`} role="status">{error}</p>
    </div>
  );
}
