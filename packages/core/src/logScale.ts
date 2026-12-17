/**
 * Логарифмическая шкала для ползунков масштаба: положение 0.5 всегда соответствует значению по умолчанию,
 * левая половина идёт от min до него, правая от него до max. Хранимые значения не меняются, это только вид в интерфейсе.
 */
export interface LogScale {
  min: number;
  /** Значение по умолчанию: ползунок стоит посередине */
  center: number;
  max: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Значение → положение ползунка 0..1 */
export function scaleToPos(v: number, s: LogScale): number {
  const x = clamp(v, s.min, s.max);
  if (x === s.center) return 0.5;
  if (x < s.center) return 0.5 - 0.5 * (Math.log(s.center / x) / Math.log(s.center / s.min));
  return 0.5 + 0.5 * (Math.log(x / s.center) / Math.log(s.max / s.center));
}

/** Положение ползунка 0..1 → значение (середина даёт ровно значение по умолчанию) */
export function posToScale(p: number, s: LogScale, digits = 3): number {
  const q = clamp(p, 0, 1);
  if (q === 0.5) return s.center;
  const v = q < 0.5 ? s.center * Math.pow(s.min / s.center, (0.5 - q) / 0.5) : s.center * Math.pow(s.max / s.center, (q - 0.5) / 0.5);
  const k = Math.pow(10, digits);
  return clamp(Math.round(v * k) / k, s.min, s.max);
}
