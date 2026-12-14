import { describe, expect, it } from "vitest";
import { snapRect } from "./snap";

const guides = { x: [0, 0.5, 1], y: [0, 0.5, 1] };
const T = 0.01;

describe("snapRect move", () => {
  it("не трогает рамку вне порога", () => {
    const r = snapRect({ x: 0.3, y: 0.3, w: 0.1, h: 0.1 }, "move", guides, T);
    expect(r.rect).toEqual({ x: 0.3, y: 0.3, w: 0.1, h: 0.1 });
    expect(r.hitX).toBeUndefined();
    expect(r.hitY).toBeUndefined();
  });

  it("тянет левый край к направляющей", () => {
    const r = snapRect({ x: 0.494, y: 0.3, w: 0.1, h: 0.1 }, "move", guides, T);
    expect(r.rect.x).toBeCloseTo(0.5);
    expect(r.hitX).toBe(0.5);
    expect(r.rect.y).toBe(0.3);
  });

  it("центр важнее края, если ближе", () => {
    // центр 0.5: x = 0.45, левый край 0.45 до гида 0.5 далеко (0.05), центр ровно на гиде
    const r = snapRect({ x: 0.453, y: 0.2, w: 0.1, h: 0.1 }, "move", guides, T);
    expect(r.rect.x).toBeCloseTo(0.45);
    expect(r.hitX).toBe(0.5);
  });

  it("правый край к правой границе", () => {
    const r = snapRect({ x: 0.89, y: 0.3, w: 0.105, h: 0.1 }, "move", guides, T);
    // правый край 0.995 → гид 1: сдвиг +0.005
    expect(r.rect.x).toBeCloseTo(0.895);
    expect(r.hitX).toBe(1);
  });

  it("независимые срабатывания по X и Y", () => {
    const r = snapRect({ x: 0.494, y: 0.993, w: 0.1, h: 0.1 }, "move", guides, T);
    expect(r.rect.x).toBeCloseTo(0.5);
    // верх 0.993 → гид 1: сдвиг +0.007
    expect(r.rect.y).toBeCloseTo(1);
    expect(r.hitX).toBe(0.5);
    expect(r.hitY).toBe(1);
  });

  it("нулевой порог — без магнита", () => {
    const r = snapRect({ x: 0.494, y: 0.494, w: 0.1, h: 0.1 }, "move", guides, 0);
    expect(r.rect).toEqual({ x: 0.494, y: 0.494, w: 0.1, h: 0.1 });
  });
});

describe("snapRect resize", () => {
  it("двигаются только включённые края", () => {
    const r = snapRect({ x: 0.494, y: 0.494, w: 0.2, h: 0.2 }, { resize: { right: true, bottom: true } }, guides, T);
    // левый край 0.494 у гида 0.5, но left выключен — x не меняется
    expect(r.rect.x).toBe(0.494);
    expect(r.rect.y).toBe(0.494);
    // правый 0.694 → не магнитится, низ 0.694 тоже
    expect(r.rect.w).toBe(0.2);
    expect(r.rect.h).toBe(0.2);
  });

  it("левый край сдвигает x и ширину с сохранением правого края", () => {
    const r = snapRect({ x: 0.504, y: 0.2, w: 0.3, h: 0.1 }, { resize: { left: true } }, guides, T);
    expect(r.rect.x).toBeCloseTo(0.5);
    expect(r.rect.w).toBeCloseTo(0.304);
    expect(r.hitX).toBe(0.5);
  });

  it("правый край меняет только ширину", () => {
    const r = snapRect({ x: 0.3, y: 0.2, w: 0.696, h: 0.1 }, { resize: { right: true } }, guides, T);
    expect(r.rect.x).toBe(0.3);
    expect(r.rect.w).toBeCloseTo(0.7);
    expect(r.hitX).toBe(1);
  });

  it("верх и низ по Y", () => {
    const r = snapRect({ x: 0.3, y: 0.494, w: 0.2, h: 0.5 }, { resize: { top: true, bottom: true } }, guides, T);
    // верх 0.494 → 0.5 (h 0.494), затем низ 0.994 → 1 (h 0.5)
    expect(r.rect.y).toBeCloseTo(0.5);
    expect(r.rect.h).toBeCloseTo(0.5);
    expect(r.hitY).toBe(1);
  });

  it("не даст отрицательный размер", () => {
    // тянем левый край вправо за правый
    const r = snapRect({ x: 0.3, y: 0.2, w: 0.1, h: 0.1 }, { resize: { left: true } }, { x: [0.9], y: [] }, T);
    expect(r.rect.w).toBeGreaterThanOrEqual(0);
  });
});
