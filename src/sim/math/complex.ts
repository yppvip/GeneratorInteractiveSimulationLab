export interface Complex {
  readonly re: number;
  readonly im: number;
}

export function complex(re: number, im = 0): Complex {
  if (!Number.isFinite(re) || !Number.isFinite(im)) throw new RangeError('复数分量必须有限。');
  return { re, im };
}

export function add(a: Complex, b: Complex): Complex {
  return complex(a.re + b.re, a.im + b.im);
}

export function subtract(a: Complex, b: Complex): Complex {
  return complex(a.re - b.re, a.im - b.im);
}

export function multiply(a: Complex, b: Complex): Complex {
  return complex(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
}

export function scale(value: Complex, factor: number): Complex {
  return complex(value.re * factor, value.im * factor);
}

export function conjugate(value: Complex): Complex {
  return complex(value.re, -value.im);
}

export function magnitude(value: Complex): number {
  const result = Math.hypot(value.re, value.im);
  if (!Number.isFinite(result)) throw new RangeError('复数幅值必须有限。');
  return result;
}

export function argument(value: Complex): number | null {
  return magnitude(value) === 0 ? null : Math.atan2(value.im, value.re);
}

export function fromPolar(radius: number, angleRad: number): Complex {
  if (radius < 0) throw new RangeError('复数幅值不能为负。');
  return complex(radius * Math.cos(angleRad), radius * Math.sin(angleRad));
}

/** The caller supplies the domain-specific denominator floor in the same units as b. */
export function divide(a: Complex, b: Complex, minimumMagnitude = 0): Complex {
  const length = magnitude(b);
  if (!Number.isFinite(minimumMagnitude) || minimumMagnitude < 0 || length === 0 || length < minimumMagnitude) {
    throw new RangeError('复数除法的分母为零或低于允许幅值。');
  }
  // Normalize before multiplying to avoid squaring very large or small components.
  const re = b.re / length;
  const im = b.im / length;
  const x = a.re / length;
  const y = a.im / length;
  return complex(x * re + y * im, y * re - x * im);
}
