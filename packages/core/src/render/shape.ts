/**
 * Скруглённый прямоугольник со сглаженными углами (corner smoothing, «суперэллипс» как в iOS и Figma).
 * Единая геометрия для холста (cardPath) и SVG (smoothRectSvg): превью в бренд-хабе совпадает с постами.
 * Алгоритм: Figma «Desperately seeking squircles», углы собраны из двух кубических кривых и дуги окружности.
 */
export interface ShapeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ShapeCmd =
  | ["M", number, number]
  | ["L", number, number]
  | ["C", number, number, number, number, number, number]
  /** Дуга окружности: конечная точка, радиус, центр и углы (для холста) */
  | ["A", number, number, number, number, number, number, number];

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Параметры одного угла в локальной системе: движемся вправо, затем поворачиваем вниз. */
function cornerParams(R: number, smoothing: number, budget: number) {
  let s = Math.max(0, Math.min(1, smoothing));
  let p = (1 + s) * R;
  s = Math.min(s, budget / R - 1);
  s = Math.max(0, s);
  p = Math.min(p, budget);
  const arcMeasure = 90 * (1 - s);
  const L = Math.sin(rad(arcMeasure / 2)) * R * Math.SQRT2;
  const alpha = (90 - arcMeasure) / 2;
  const p3p4 = R * Math.tan(rad(alpha / 2));
  const beta = 45 * s;
  const c = p3p4 * Math.cos(rad(beta));
  const d = c * Math.tan(rad(beta));
  const b = (p - L - c - d) / 3;
  const a = 2 * b;
  return { p, L, a, b, c, d };
}

export function smoothRectCommands(r: ShapeRect, radius: number, smoothing = 0): ShapeCmd[] {
  const budget = Math.min(r.w, r.h) / 2;
  const R = Math.max(0, Math.min(radius, budget));
  if (R <= 0.01) {
    return [["M", r.x, r.y], ["L", r.x + r.w, r.y], ["L", r.x + r.w, r.y + r.h], ["L", r.x, r.y + r.h], ["L", r.x, r.y]];
  }
  const { p, L, a, b, c, d } = cornerParams(R, smoothing, budget);
  const cmds: ShapeCmd[] = [];
  // Вершины и повороты: правый верхний, правый нижний, левый нижний, левый верхний
  const corners: [number, number, number][] = [
    [r.x + r.w, r.y, 0],
    [r.x + r.w, r.y + r.h, 1],
    [r.x, r.y + r.h, 2],
    [r.x, r.y, 3],
  ];
  const rot = (k: number, x: number, y: number): [number, number] => {
    switch (k) {
      case 0: return [x, y];
      case 1: return [-y, x];
      case 2: return [-x, -y];
      default: return [y, -x];
    }
  };
  let first = true;
  for (const [vx, vy, k] of corners) {
    const g = (x: number, y: number): [number, number] => {
      const [rx, ry] = rot(k, x, y);
      return [vx + rx, vy + ry];
    };
    const start = g(-p, 0);
    cmds.push(first ? ["M", ...start] : ["L", ...start]);
    first = false;
    const c1 = g(-p + a, 0);
    const c2 = g(-p + a + b, 0);
    const e1 = g(-p + a + b + c, d);
    cmds.push(["C", ...c1, ...c2, ...e1]);
    // Дуга окружности радиуса R из e1 в e2; центр лежит внутри фигуры
    const e2l: [number, number] = [-p + a + b + c + L, d + L];
    const e2 = g(...e2l);
    const mid: [number, number] = [(-p + a + b + c + e2l[0]) / 2, (d + e2l[1]) / 2];
    const half = (L * Math.SQRT2) / 2;
    const off = Math.sqrt(Math.max(0, R * R - half * half));
    const center = g(mid[0] - off / Math.SQRT2, mid[1] + off / Math.SQRT2);
    const a0 = Math.atan2(e1[1] - center[1], e1[0] - center[0]);
    let a1 = Math.atan2(e2[1] - center[1], e2[0] - center[0]);
    while (a1 < a0) a1 += Math.PI * 2;
    cmds.push(["A", e2[0], e2[1], R, center[0], center[1], a0, a1]);
    const f1 = g(-p + a + b + c + L + d, d + L + c);
    const f2 = g(-p + a + b + c + L + d, d + L + b + c);
    const f3 = g(0, p);
    cmds.push(["C", ...f1, ...f2, ...f3]);
  }
  cmds.push(["L", ...(cmds[0].slice(1) as [number, number])]);
  return cmds;
}

/** Путь на холсте. */
export function smoothRectPath(ctx: any, r: ShapeRect, radius: number, smoothing = 0, begin = true): void {
  if (begin) ctx.beginPath();
  for (const c of smoothRectCommands(r, radius, smoothing)) {
    if (c[0] === "M") ctx.moveTo(c[1], c[2]);
    else if (c[0] === "L") ctx.lineTo(c[1], c[2]);
    else if (c[0] === "C") ctx.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else ctx.arc(c[4], c[5], c[3], c[6], c[7], false);
  }
  ctx.closePath();
}

/** Строка для атрибута d у SVG path. */
export function smoothRectSvg(r: ShapeRect, radius: number, smoothing = 0): string {
  const f = (n: number) => +n.toFixed(2);
  return (
    smoothRectCommands(r, radius, smoothing)
      .map((c) => {
        if (c[0] === "M" || c[0] === "L") return `${c[0]}${f(c[1])} ${f(c[2])}`;
        if (c[0] === "C") return `C${f(c[1])} ${f(c[2])} ${f(c[3])} ${f(c[4])} ${f(c[5])} ${f(c[6])}`;
        return `A${f(c[3])} ${f(c[3])} 0 0 1 ${f(c[1])} ${f(c[2])}`;
      })
      .join("") + "Z"
  );
}
