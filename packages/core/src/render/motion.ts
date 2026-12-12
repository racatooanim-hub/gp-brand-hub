/**
 * Анимации постов. Каждый кадр это обычный рендер поста для момента времени `time`:
 * движок получает MotionState из motionAt() и сдвигает фон, объект, стекло, текст.
 * Параметры пресетов лежат в motion/presets.json (DEFAULT_MOTION повторяет этот файл).
 */
import type { Template } from "./types";

export type MotionId = "bgDrift" | "objectFloat" | "glassSweep" | "flutedShift" | "textReveal" | "pulseAccent" | "pixelIn" | "counter";

export interface MotionPresetDef {
  id: MotionId;
  title: string;
  description: string;
  /** Сила эффекта, 1 это обычная */
  strength: number;
  /** Сколько раз эффект повторяется за ролик (целое число, чтобы петля была бесшовной) */
  cycles: number;
  /** Зацикливается ли сам по себе без скачка (появления и счётчик играют один раз) */
  seamless: boolean;
}

export interface MotionConfig {
  version: number;
  fps: number;
  duration: { min: number; max: number; default: number };
  presets: MotionPresetDef[];
}

/** Что выбрано в посте */
export interface PostMotion {
  presets: string[];
  /** секунды */
  duration: number;
  /** Появления в конце плавно гаснут, чтобы ролик можно было крутить по кругу */
  loop: boolean;
}

export const DEFAULT_MOTION: MotionConfig = {
  version: 1,
  fps: 30,
  duration: { min: 3, max: 8, default: 5 },
  presets: [
    { id: "bgDrift", title: "Дрейф фона", description: "Фон мягко приближается и отдаляется с лёгким растяжением, по нему плавают размытые пятна света разного размера.", strength: 1, cycles: 1, seamless: true },
    { id: "objectFloat", title: "Парение объекта", description: "3D-объект плавно покачивается вверх-вниз.", strength: 1, cycles: 2, seamless: true },
    { id: "glassSweep", title: "Блик по стеклу", description: "Диагональный блик пробегает по стеклянной карточке.", strength: 1, cycles: 1, seamless: true },
    { id: "flutedShift", title: "Ребристое стекло", description: "Рёбра рифлёного стекла медленно смещаются, свет переливается за ними.", strength: 1, cycles: 1, seamless: true },
    { id: "textReveal", title: "Появление текста", description: "Текст выезжает построчно снизу и проявляется.", strength: 1, cycles: 1, seamless: false },
    { id: "pulseAccent", title: "Пульс акцента", description: "Мягкая пульсация акцентного цвета, бейджа и маркеров списка.", strength: 1, cycles: 3, seamless: true },
    { id: "pixelIn", title: "Пиксельное появление", description: "Логотип и объект собираются из крупных пикселей.", strength: 1, cycles: 1, seamless: false },
    { id: "counter", title: "Счётчик", description: "Число разгоняется от нуля и на финальном значении вспыхивает.", strength: 1, cycles: 1, seamless: false },
  ],
};

export const MOTION_IDS = DEFAULT_MOTION.presets.map((p) => p.id) as MotionId[];

export interface MotionState {
  time: number;
  duration: number;
  /** Дрейф фона: мягкое приближение с лёгким растяжением (kx и ky не меньше 1), небольшой сдвиг, фаза плавающих пятен 0..1 */
  drift: { kx: number; ky: number; dx: number; dy: number; phase: number; strength: number } | null;
  /** -1..1, умножается на высоту объекта */
  float: number | null;
  /** Положение блика по диагонали: -0.4..1.4 (за пределами карточки блика нет) */
  sheen: number | null;
  /** Смещение рёбер в долях ширины ребра, 0..1 */
  shift: number | null;
  /** Прогресс появления текста 0..1 */
  reveal: number | null;
  /** 0..1 */
  pulse: number | null;
  /** Прогресс сборки из пикселей 0..1 */
  pixel: number | null;
  /** Прогресс счётчика 0..1 */
  counter: number | null;
  /** Вспышка числа в момент, когда счётчик дошёл до цели: 0..1, два мигания с затуханием */
  counterFlash: number | null;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t: number) => t * t * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Прогресс появления: вход с задержкой, а в петле ещё и плавный выход в конце */
function enter(time: number, duration: number, delay: number, inDur: number, loop: boolean, outDur: number): number {
  const up = easeOutCubic(clamp01((time - delay) / inDur));
  if (!loop) return up;
  const out = 1 - easeInCubic(clamp01((time - (duration - outDur)) / outDur));
  return up * out;
}

export function clampDuration(cfg: MotionConfig, d: number): number {
  const v = Number.isFinite(d) ? d : cfg.duration.default;
  return Math.max(cfg.duration.min, Math.min(cfg.duration.max, v));
}

export function motionAt(cfg: MotionConfig, m: PostMotion, time: number): MotionState {
  const D = clampDuration(cfg, m.duration);
  // Кадр на границе ролика равен первому: так петля замыкается без повтора кадра
  const t = Math.max(0, Math.min(D, time));
  const on = (id: MotionId) => {
    if (!m.presets.includes(id)) return null;
    return cfg.presets.find((p) => p.id === id) ?? DEFAULT_MOTION.presets.find((p) => p.id === id)!;
  };
  const phase = (c: number) => ((t / D) * Math.max(1, Math.round(c))) % 1;
  const TAU = Math.PI * 2;
  const s: MotionState = { time: t, duration: D, drift: null, float: null, sheen: null, shift: null, reveal: null, pulse: null, pixel: null, counter: null, counterFlash: null };

  const drift = on("bgDrift");
  if (drift) {
    const ph = phase(drift.cycles);
    const k = drift.strength;
    // Дыхание: плавно приближаемся и возвращаемся. По осям фаза разная, отсюда лёгкое растяжение
    const ex = (1 - Math.cos(TAU * ph)) / 2;
    const ey = (1 - Math.cos(TAU * ph + 1.2)) / 2;
    const kx = 1 + 0.1 * k * ex;
    const ky = 1 + 0.06 * k * ey;
    // Сдвиг не больше половины запаса от увеличения, чтобы края не открывались
    s.drift = { kx, ky, dx: Math.sin(TAU * ph) * (kx - 1) * 0.25, dy: Math.sin(TAU * ph + 2) * (ky - 1) * 0.25, phase: ph, strength: k };
  }
  const fl = on("objectFloat");
  if (fl) s.float = Math.sin(TAU * phase(fl.cycles)) * fl.strength;
  const sw = on("glassSweep");
  if (sw) {
    const ph = phase(sw.cycles);
    // Блик бежит первые 60% периода, остальное время карточка спокойна
    s.sheen = ph < 0.6 ? -0.4 + 1.8 * smooth(ph / 0.6) : null;
  }
  const fs = on("flutedShift");
  if (fs) s.shift = phase(fs.cycles) * fs.strength;
  const tr = on("textReveal");
  if (tr) s.reveal = enter(t, D, 0.2, Math.min(1.8, Math.max(0.9, D * 0.3)), m.loop, 0.6);
  const pu = on("pulseAccent");
  if (pu) s.pulse = ((1 - Math.cos(TAU * phase(pu.cycles))) / 2) * pu.strength;
  const px = on("pixelIn");
  if (px) s.pixel = enter(t, D, 0.1, Math.min(1.6, Math.max(0.8, D * 0.26)), m.loop, 0.5);
  const co = on("counter");
  if (co) {
    // Число разгоняется и «врезается» в итог: на посадке вспышка, которая дважды мигает и гаснет
    const cStart = 0.2;
    const cDur = Math.min(2.6, Math.max(1.2, D * 0.45));
    const raw = clamp01((t - cStart) / cDur);
    s.counter = raw * raw;
    const u = (t - cStart - cDur) / 0.8;
    s.counterFlash = u >= 0 && u < 1 ? (1 - u) * ((1 + Math.cos(TAU * 2 * u)) / 2) * co.strength : 0;
  }
  return s;
}

/** Какие пресеты имеет смысл предлагать для шаблона. */
export function applicablePresets(template: Template, cfg: MotionConfig = DEFAULT_MOTION): MotionPresetDef[] {
  const allowed = template.motion;
  return cfg.presets.filter((p) => !allowed || allowed.includes(p.id));
}

const NUM_RE = /(\d+(?:[  ,]\d{3})+|\d+)(?:([.,])(\d+))?/;

/** Число в тексте набегает от нуля: «1 000+» при p=0.5 даёт «500+». Остальной текст не меняется. */
export function countText(text: string, p: number): string {
  const m = NUM_RE.exec(text);
  if (!m) return text;
  const q = clamp01(p);
  const sep = /[  ,]/.exec(m[1])?.[0] ?? "";
  const target = Number(m[1].replace(/[  ,]/g, ""));
  const dec = m[3];
  let out: string;
  if (dec) {
    const full = Number(`${target}.${dec}`);
    out = (full * q).toFixed(dec.length).replace(".", m[2]!);
  } else {
    const n = Math.round(target * q);
    out = sep ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep) : String(n);
  }
  return text.slice(0, m.index) + out + text.slice(m.index + m[0].length);
}

/** Делит строку на текст до числа, само число (с разделителями и дробью) и текст после него. */
export function splitCount(text: string): { pre: string; num: string; suf: string } | null {
  const m = NUM_RE.exec(text);
  if (!m) return null;
  return { pre: text.slice(0, m.index), num: m[0], suf: text.slice(m.index + m[0].length) };
}

export function hasCounter(text: string): boolean {
  return /\d/.test(text);
}
