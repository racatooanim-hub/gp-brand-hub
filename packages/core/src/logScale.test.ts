import { describe, expect, it } from "vitest";
import { posToScale, scaleToPos, type LogScale } from "./logScale";

const scales: LogScale[] = [
  { min: 0.2, center: 1, max: 5 },
  { min: 0.05, center: 0.6, max: 2.5 },
  { min: 0.25, center: 1, max: 4 },
];

describe("логарифмическая шкала ползунков", () => {
  it("значение по умолчанию стоит ровно посередине и обратно", () => {
    for (const s of scales) {
      expect(scaleToPos(s.center, s)).toBe(0.5);
      expect(posToScale(0.5, s)).toBe(s.center);
    }
  });

  it("края шкалы совпадают с min и max", () => {
    for (const s of scales) {
      expect(posToScale(0, s)).toBe(s.min);
      expect(posToScale(1, s)).toBe(s.max);
      expect(scaleToPos(s.min, s)).toBe(0);
      expect(scaleToPos(s.max, s)).toBe(1);
    }
  });

  it("шкала монотонна и обратима с точностью округления", () => {
    for (const s of scales) {
      let prev = -Infinity;
      for (let p = 0; p <= 1.0001; p += 0.01) {
        const v = posToScale(p, s, 6);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
        expect(Math.abs(scaleToPos(v, s) - Math.min(1, p))).toBeLessThan(1e-4);
      }
    }
  });

  it("половина пути от центра вправо даёт геометрическое среднее", () => {
    const s = { min: 0.25, center: 1, max: 4 };
    expect(posToScale(0.75, s)).toBeCloseTo(2, 3);
    expect(posToScale(0.25, s)).toBeCloseTo(0.5, 3);
  });

  it("значения вне диапазона зажимаются, старые значения не теряются", () => {
    const s = { min: 0.2, center: 1, max: 5 };
    for (const v of [0.3, 0.75, 1, 1.5, 3.3, 5]) expect(posToScale(scaleToPos(v, s), s, 2)).toBeCloseTo(v, 1);
    expect(scaleToPos(100, s)).toBe(1);
    expect(scaleToPos(0.001, s)).toBe(0);
  });
});
