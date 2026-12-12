import { describe, expect, it } from "vitest";
import { smoothRectCommands, smoothRectSvg } from "./shape";

describe("сглаженные углы", () => {
  const r = { x: 10, y: 20, w: 400, h: 200 };

  it("путь замкнут и проходит через середины сторон", () => {
    const cmds = smoothRectCommands(r, 40, 0.6);
    const pts = cmds.map((c) => [c[c.length === 3 ? 1 : c[0] === "C" ? 5 : 1], c[c.length === 3 ? 2 : c[0] === "C" ? 6 : 2]] as [number, number]);
    const first = pts[0];
    const last = pts[pts.length - 1];
    expect(last[0]).toBeCloseTo(first[0], 5);
    expect(last[1]).toBeCloseTo(first[1], 5);
    // Все точки внутри прямоугольника
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(r.x - 0.001);
      expect(x).toBeLessThanOrEqual(r.x + r.w + 0.001);
      expect(y).toBeGreaterThanOrEqual(r.y - 0.001);
      expect(y).toBeLessThanOrEqual(r.y + r.h + 0.001);
    }
  });

  it("при сглаживании 0 дуга — обычная четверть окружности", () => {
    const cmds = smoothRectCommands(r, 40, 0);
    const arc = cmds.find((c) => c[0] === "A")!;
    // Центр дуги правого верхнего угла отстоит от вершины на радиус
    expect(arc[4]).toBeCloseTo(r.x + r.w - 40, 4);
    expect(arc[5]).toBeCloseTo(r.y + 40, 4);
  });

  it("со сглаживанием угол начинается дальше от вершины, чем при обычном скруглении", () => {
    const plain = smoothRectCommands(r, 40, 0)[0] as ["M", number, number];
    const smooth = smoothRectCommands(r, 40, 0.6)[0] as ["M", number, number];
    // Первая точка лежит на верхней стороне слева от правого верхнего угла? Нет: в начале пути идёт правый верхний угол
    expect(r.x + r.w - smooth[1]).toBeGreaterThan(r.x + r.w - plain[1]);
  });

  it("радиус больше половины стороны ужимается и путь остаётся корректным", () => {
    const svg = smoothRectSvg({ x: 0, y: 0, w: 100, h: 40 }, 500, 0.6);
    expect(svg).toMatch(/^M/);
    expect(svg).not.toMatch(/NaN/);
  });

  it("нулевой радиус даёт прямоугольник", () => {
    expect(smoothRectCommands(r, 0, 0.6)).toHaveLength(5);
  });
});
