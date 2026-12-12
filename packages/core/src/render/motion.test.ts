import { describe, expect, it } from "vitest";
import { applicablePresets, clampDuration, countText, DEFAULT_MOTION, motionAt, MOTION_IDS, splitCount, type PostMotion } from "./motion";
import type { Template } from "./types";

const all = (over: Partial<PostMotion> = {}): PostMotion => ({ presets: [...MOTION_IDS], duration: 5, loop: false, ...over });
const cfg = DEFAULT_MOTION;

describe("motionAt", () => {
  it("замкнутые пресеты на границе ролика равны первому кадру", () => {
    for (const D of [3, 5, 8]) {
      const a = motionAt(cfg, all({ duration: D }), 0);
      const b = motionAt(cfg, all({ duration: D }), D);
      expect(b.drift).toEqual(a.drift);
      expect(b.float).toBeCloseTo(a.float!, 9);
      expect(b.sheen).toEqual(a.sheen);
      expect(b.shift).toBeCloseTo(a.shift!, 9);
      expect(b.pulse).toBeCloseTo(a.pulse!, 9);
    }
  });

  it("дрейф не открывает края картинки: сдвиг меньше запаса от увеличения", () => {
    for (let t = 0; t <= 5; t += 0.05) {
      const d = motionAt(cfg, all(), t).drift!;
      expect(d.kx).toBeGreaterThanOrEqual(1);
      expect(d.ky).toBeGreaterThanOrEqual(1);
      expect(Math.abs(d.dx)).toBeLessThanOrEqual((d.kx - 1) / 2 + 1e-9);
      expect(Math.abs(d.dy)).toBeLessThanOrEqual((d.ky - 1) / 2 + 1e-9);
    }
  });

  it("блик пробегает по карточке и затем исчезает", () => {
    const seen = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5].map((t) => motionAt(cfg, all(), t).sheen);
    expect(seen.some((v) => v !== null && v > 0 && v < 1)).toBe(true);
    expect(seen.some((v) => v === null)).toBe(true);
  });

  it("появления: ноль в начале, единица в середине, а в петле снова гаснут", () => {
    const start = motionAt(cfg, all(), 0);
    expect(start.reveal).toBe(0);
    expect(start.pixel).toBe(0);
    expect(start.counter).toBe(0);
    const mid = motionAt(cfg, all(), 2.5);
    expect([mid.reveal, mid.pixel, mid.counter]).toEqual([1, 1, 1]);
    const end = motionAt(cfg, all({ loop: false }), 5);
    expect(end.reveal).toBe(1);
    const looped = motionAt(cfg, all({ loop: true }), 5);
    expect(looped.reveal).toBeCloseTo(0, 9);
    expect(looped.pixel).toBeCloseTo(0, 9);
    // счётчик в петле остаётся на итоговом числе
    expect(looped.counter).toBe(1);
  });

  it("счётчик разгоняется, на посадке вспыхивает дважды и затухает", () => {
    const c = (t: number) => motionAt(cfg, all({ presets: ["counter"], duration: 5 }), t);
    // скорость растёт к концу: вторая половина пути проходится быстрее первой
    const landing = 0.2 + Math.min(2.6, Math.max(1.2, 5 * 0.45));
    const half = c(0.2 + (landing - 0.2) / 2).counter!;
    expect(half).toBeLessThan(0.3);
    expect(c(landing).counter).toBe(1);
    expect(c(0.2).counterFlash).toBe(0);
    expect(c(landing).counterFlash).toBeCloseTo(1, 9);
    // между вспышками есть провал, затем второй всплеск поменьше
    const trough = c(landing + 0.8 * 0.25).counterFlash!;
    const second = c(landing + 0.8 * 0.5).counterFlash!;
    expect(trough).toBeLessThan(0.05);
    expect(second).toBeGreaterThan(0.3);
    expect(second).toBeLessThan(0.6);
    expect(c(landing + 0.9).counterFlash).toBe(0);
  });

  it("splitCount делит строку на текст, число и остаток", () => {
    expect(splitCount("игр: 1 000+ штук")).toEqual({ pre: "игр: ", num: "1 000", suf: "+ штук" });
    expect(splitCount("4,5 млн")).toEqual({ pre: "", num: "4,5", suf: " млн" });
    expect(splitCount("без числа")).toBeNull();
  });

  it("выключенные пресеты не дают состояния", () => {
    const s = motionAt(cfg, all({ presets: ["bgDrift"] }), 1);
    expect(s.drift).not.toBeNull();
    expect([s.float, s.sheen, s.shift, s.reveal, s.pulse, s.pixel, s.counter]).toEqual([null, null, null, null, null, null, null]);
  });

  it("длительность ограничена настройками", () => {
    expect(clampDuration(cfg, 1)).toBe(3);
    expect(clampDuration(cfg, 99)).toBe(8);
    expect(clampDuration(cfg, NaN)).toBe(5);
  });
});

describe("countText", () => {
  it("число набегает от нуля, остальной текст не меняется", () => {
    expect(countText("1000+", 0)).toBe("0+");
    expect(countText("1000+", 0.5)).toBe("500+");
    expect(countText("1000+", 1)).toBe("1000+");
    expect(countText("5 лет на рынке", 0.4)).toBe("2 лет на рынке");
  });
  it("сохраняет разделитель тысяч", () => {
    expect(countText("1 000 000 игр", 0.5)).toBe("500 000 игр");
    expect(countText("12\u00A0500+", 1)).toBe("12\u00A0500+");
  });
  it("работает с десятичной частью и без цифр", () => {
    expect(countText("3.5x быстрее", 1)).toBe("3.5x быстрее");
    expect(countText("3,5x", 0.5)).toBe("1,8x");
    expect(countText("без цифр", 0.3)).toBe("без цифр");
  });
});

describe("applicablePresets", () => {
  it("берёт только то, что перечислено в шаблоне", () => {
    const t = { motion: ["counter", "bgDrift"] } as Template;
    expect(applicablePresets(t).map((p) => p.id)).toEqual(["bgDrift", "counter"]);
    expect(applicablePresets({} as Template).length).toBe(cfg.presets.length);
  });
});
