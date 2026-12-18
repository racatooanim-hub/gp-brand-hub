import { expect, it } from "vitest";
import { decorRect, slottedDecor } from "./engine";
import { DECOR_SLOTS } from "./types";

it("все 25 позиций удерживают повёрнутую абстракцию в заданном прямоугольнике", () => {
  expect(new Set(DECOR_SLOTS).size).toBe(25);
  for (const [w, h] of [[920, 920], [920, 1190], [920, 1330], [1120, 592]]) {
    const area = { x: 80, y: 64, w, h };
    const points = new Set<string>();
    for (const slot of DECOR_SLOTS) {
      const small = decorRect(area, slot, 150, 100);
      points.add([small.x, small.y].join());
      for (const degrees of [0, 45, -72, 90, 180]) {
        const a = Math.abs(Math.cos(degrees * Math.PI / 180)), b = Math.abs(Math.sin(degrees * Math.PI / 180));
        const r = decorRect(area, slot, 2400, 1100, degrees);
        const dx = (r.w * a + r.h * b) / 2, dy = (r.w * b + r.h * a) / 2;
        expect(Math.abs(r.x + r.w / 2 - area.x - w / 2) + dx).toBeLessThanOrEqual(w / 2 + 1e-6);
        expect(Math.abs(r.y + r.h / 2 - area.y - h / 2) + dy).toBeLessThanOrEqual(h / 2 + 1e-6);
        expect(r.w / r.h).toBeCloseTo(24 / 11);
      }
    }
    expect(points.size).toBe(25);
    expect(decorRect(area, "bl", 150, 100)).toEqual({ x: area.x, y: area.y + h - 100, w: 150, h: 100 });
  }
});

it("абстракции примыкают к обрезу и сохраняют долю короткой стороны", () => {
  for (const [w, h] of [[1080, 1080], [1080, 1350], [1080, 1920], [1280, 720]]) {
    for (const [iw, ih] of [[200, 80], [80, 200]]) {
      const r = slottedDecor(w, h, "bl", 0.32, iw, ih);
      expect(r.x).toBeCloseTo(0);
      expect(r.y + r.h).toBeCloseTo(h);
      expect(Math.max(r.w, r.h)).toBeCloseTo(0.32 * Math.min(w, h));
      const rotated = slottedDecor(w, h, "tr", 0.32, iw, ih, 90);
      expect(rotated.x + (rotated.w + rotated.h) / 2).toBeCloseTo(w);
      expect(rotated.y + (rotated.h - rotated.w) / 2).toBeCloseTo(0);
    }
  }
});
