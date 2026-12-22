import { frameCuts, type FrameCuts } from "./frameFit";
/** Низкоуровневая отрисовка: скругления, размытие без ctx.filter (его нет в Safari), шум, стекло. */
import type { BrandTokens } from "../tokens";
import { hexToRgb, isHex } from "../color";
import type { RenderEnv } from "./types";
import { smoothRectPath } from "./shape";

type Ctx = any;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Путь скруглённого прямоугольника. Со smoothing > 0 углы сглажены (см. shape.ts). */
export function cardPath(ctx: Ctx, r: Rect, radius: number, smoothing = 0, begin = true): void {
  smoothRectPath(ctx, r, radius, smoothing, begin);
}

/** Детерминированный генератор: одинаковые данные дают одинаковый файл. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const noiseCache = new WeakMap<object, any>();

/** Плитка шума 128x128, одна и та же для любого рендера. */
export function noiseTile(env: RenderEnv): any {
  const hit = noiseCache.get(env);
  if (hit) return hit;
  const size = 128;
  const c = env.createCanvas(size, size);
  const x = c.getContext("2d");
  const img = x.createImageData(size, size);
  const rnd = mulberry32(20260601);
  for (let i = 0; i < size * size; i++) {
    const v = Math.floor(rnd() * 256);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  noiseCache.set(env, c);
  return c;
}

export function drawNoise(ctx: Ctx, env: RenderEnv, rect: Rect, alpha: number, pixelScale: number): void {
  if (alpha <= 0) return;
  const tile = noiseTile(env);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = "overlay";
  const pattern = ctx.createPattern(tile, "repeat");
  if (pattern) {
    // Зерно привязано к пикселям холста, а не к масштабу превью
    ctx.translate(rect.x, rect.y);
    ctx.scale(1 / pixelScale, 1 / pixelScale);
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, rect.w * pixelScale, rect.h * pixelScale);
  }
  ctx.restore();
}

/** Размеры трёх проходов box-blur, дающих гауссово размытие с сигмой sigma (метод Иво Кокса). */
function boxesForGauss(sigma: number, n = 3): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wu));
}

/** Один проход размытия по строкам или столбцам с повтором краевых пикселей. */
function boxPass(src: Uint8ClampedArray, dst: Uint8ClampedArray, w: number, h: number, r: number, horizontal: boolean): void {
  const lines = horizontal ? h : w;
  const len = horizontal ? w : h;
  const step = horizontal ? 4 : w * 4;
  const lineStep = horizontal ? w * 4 : 4;
  const inv = 1 / (r + r + 1);
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    for (let ch = 0; ch < 4; ch++) {
      const o = base + ch;
      const first = src[o];
      let acc = r * first;
      for (let k = 0; k <= r; k++) acc += src[o + Math.min(k, len - 1) * step];
      for (let i = 0; i < len; i++) {
        dst[o + i * step] = acc * inv;
        const add = src[o + Math.min(i + r + 1, len - 1) * step];
        const sub = i - r < 0 ? first : src[o + (i - r) * step];
        acc += add - sub;
      }
    }
  }
}

/**
 * Гауссово размытие области без ctx.filter (его нет в Safari). Сначала уменьшаем картинку
 * (это дёшево и сглаживает), потом честно размываем в уменьшенном размере тремя проходами box-blur
 * и растягиваем обратно с билинейной интерполяцией. Так нет ни блочности, ни «пикселей».
 * radius в пикселях холста, примерно как blur() в CSS.
 */
export function blurRegion(ctx: Ctx, env: RenderEnv, src: any, sx: number, sy: number, sw: number, sh: number, radius: number): any {
  const W = Math.max(1, Math.round(sw));
  const H = Math.max(1, Math.round(sh));
  const out = env.createCanvas(W, H);
  const ox = out.getContext("2d");
  ox.imageSmoothingEnabled = true;
  ox.imageSmoothingQuality = "high";
  if (radius < 0.75) {
    ox.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
    return out;
  }
  // Целимся в сигму около 6 пикселей после уменьшения
  const sigmaFull = radius / 2;
  const f = Math.max(1, Math.pow(2, Math.ceil(Math.log2(Math.max(1, sigmaFull / 6)))));
  const w = Math.max(2, Math.round(W / f));
  const h = Math.max(2, Math.round(H / f));
  // Уменьшаем ступенями по два, чтобы не терять данные
  let cur = env.createCanvas(W, H);
  let cx = cur.getContext("2d");
  cx.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
  let cw = W;
  let ch = H;
  while (cw > w * 1.5) {
    const nw = Math.max(w, Math.round(cw / 2));
    const nh = Math.max(h, Math.round(ch / 2));
    const next = env.createCanvas(nw, nh);
    const nx = next.getContext("2d");
    nx.imageSmoothingEnabled = true;
    nx.imageSmoothingQuality = "high";
    nx.drawImage(cur, 0, 0, nw, nh);
    cur = next;
    cx = nx;
    cw = nw;
    ch = nh;
  }
  const img = cx.getImageData(0, 0, cw, ch);
  const sigma = Math.max(0.6, sigmaFull / (W / cw));
  let a = img.data;
  let b = new Uint8ClampedArray(a.length);
  for (const bw of boxesForGauss(sigma)) {
    const r = Math.max(0, (bw - 1) / 2);
    boxPass(a, b, cw, ch, r, true);
    boxPass(b, a, cw, ch, r, false);
  }
  cx.putImageData(img, 0, 0);
  // Растягиваем обратно, не дублируя края
  ox.drawImage(cur, 0, 0, cw, ch, 0, 0, W, H);
  return out;
}

function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function colorWithAlpha(color: string, a: number): string {
  return isHex(color) ? rgba(color, a) : color;
}

export type GlassKind = "frosted" | "fluted";

/** Копия области холста под карточкой, размытая на radius пикселей холста. Результат размером с карточку. */
function backdropOf(ctx: Ctx, env: RenderEnv, canvasW: number, canvasH: number, rect: Rect, blurPx: number, px: number) {
  const pad = Math.ceil(blurPx * 1.2) + 4;
  const sx = Math.max(0, Math.floor(rect.x * px - pad));
  const sy = Math.max(0, Math.floor(rect.y * px - pad));
  const ex = Math.min(canvasW, Math.ceil((rect.x + rect.w) * px + pad));
  const ey = Math.min(canvasH, Math.ceil((rect.y + rect.h) * px + pad));
  const blurred = blurRegion(ctx, env, ctx.canvas, sx, sy, ex - sx, ey - sy, blurPx);
  return { blurred, sx, sy, w: ex - sx, h: ey - sy };
}

/**
 * Рифлёное стекло (reeded glass): вертикальные рёбра-линзы, каждое показывает сжатую и перевёрнутую
 * часть фона, блик на одном краю и тень на другом. Параметры из brand.glass.fluted.
 */
function drawFlutedBody(ctx: Ctx, env: RenderEnv, brand: BrandTokens, canvasW: number, canvasH: number, rect: Rect, S: number, px: number, shift = 0): void {
  const f = brand.glass.fluted;
  const blurred = backdropOf(ctx, env, canvasW, canvasH, rect, f.blur * S * px, px);

  // Фон под карточкой, повёрнутый так, чтобы рёбра стали вертикальными
  const ang = (f.ribAngle * Math.PI) / 180;
  const cw = rect.w * px;
  const ch = rect.h * px;
  const D = Math.ceil(Math.hypot(cw, ch)) + 2;
  const rotated = env.createCanvas(D, D);
  const rx = rotated.getContext("2d");
  rx.translate(D / 2, D / 2);
  rx.rotate(-ang);
  rx.drawImage(blurred.blurred, blurred.sx - rect.x * px - cw / 2, blurred.sy - rect.y * px - ch / 2);
  // Края за пределами карточки дублируем, чтобы рёбра у границы не темнели
  rx.setTransform(1, 0, 0, 1, 0, 0);

  const ribW = Math.max(3, f.ribWidth * S); // логические единицы
  const half = D / px / 2;
  const n = Math.ceil(D / px / ribW) + 2;
  const first = -Math.floor(n / 2);
  const spread = 1 + f.distortion * 2; // ширина выборки относительно ширины ребра
  const flip = f.distortion >= 0.4;

  ctx.save();
  ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2);
  ctx.rotate(ang);
  for (let i = first; i < first + n; i++) {
    const x0 = (i + shift) * ribW;
    const centerSrc = (x0 + ribW / 2 + half) * px; // в пикселях повёрнутого холста
    const srcW = ribW * px * spread;
    const sx = centerSrc - srcW / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, -half, ribW, half * 2);
    ctx.clip();
    if (flip) {
      ctx.translate(x0 + ribW / 2, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(rotated, sx, 0, srcW, D, -ribW / 2, -half, ribW, half * 2);
    } else {
      ctx.drawImage(rotated, sx, 0, srcW, D, x0, -half, ribW, half * 2);
    }
    ctx.restore();
    // Блик слева и тень справа, как у цилиндрической линзы
    const g = ctx.createLinearGradient(x0, 0, x0 + ribW, 0);
    g.addColorStop(0, `rgba(255,255,255,${f.highlight})`);
    g.addColorStop(0.22, `rgba(255,255,255,${f.highlight * 0.25})`);
    g.addColorStop(0.6, "rgba(255,255,255,0)");
    g.addColorStop(1, `rgba(0,0,0,${f.highlight * 1.1})`);
    ctx.fillStyle = g;
    ctx.fillRect(x0, -half, ribW, half * 2);
    // Тонкая тёмная щель между рёбрами
    ctx.fillStyle = `rgba(0,0,0,${0.18 + f.highlight * 0.3})`;
    ctx.fillRect(x0 - 0.5 / px, -half, Math.max(1 / px, 1 * S), half * 2);
  }
  ctx.restore();
}

export type GlassTone = "clear" | "dark" | "light";
/** slab: толстая плита с яркой кромкой и преломлением; classic: прежнее лёгкое матовое стекло с тонкой обводкой */
export type GlassStyle = "slab" | "classic";

export interface ToneRecipe {
  /** Заливка поверх размытого фона */
  tint: string;
  /** Насколько обесцветить фон под стеклом, 0..1 */
  desat: number;
  /** Сила диагонального блика */
  sheen: number;
  /** Множитель яркости кромки */
  rim: number;
}

export const DEFAULT_TONES: Record<GlassTone, ToneRecipe> = {
  clear: { tint: "rgba(30,36,33,0.10)", desat: 0.3, sheen: 0.17, rim: 1 },
  dark: { tint: "rgba(4,6,5,0.66)", desat: 0.25, sheen: 0.07, rim: 0.7 },
  light: { tint: "rgba(255,255,255,0.40)", desat: 0.15, sheen: 0.3, rim: 1 },
};

export function toneRecipe(brand: BrandTokens, tone: GlassTone): ToneRecipe {
  return { ...DEFAULT_TONES[tone], ...(brand.glass.tones?.[tone] ?? {}) };
}

/**
 * Стекло карточки из рецептов brand.glass: матовое (frosted) или рифлёное (fluted), тон
 * «прозрачное / тёмное / светлое». Толстая плита: размытый фон, преломление у края, диагональный
 * блик и яркая кромка. Размытие настоящее (гауссово), без блочности.
 */
export function drawGlass(
  ctx: Ctx,
  env: RenderEnv,
  brand: BrandTokens,
  canvasW: number,
  canvasH: number,
  rect: Rect,
  radius: number,
  S: number,
  pixelScale: number,
  kind: GlassKind = "frosted",
  tone: GlassTone = "clear",
  grain = true,
  style: GlassStyle = "slab",
  shift = 0,
): void {
  const g = brand.glass.frosted;
  const px = pixelScale;
  const smoothing = brand.radius.smoothing;
  const rimCfg = { width: 3, strength: 1, refraction: 30, ...(brand.glass.rim ?? {}) };
  const t = toneRecipe(brand, tone);

  ctx.save();
  cardPath(ctx, rect, radius, smoothing);
  ctx.clip();

  // 1. Тело: размытый фон
  let backdrop: ReturnType<typeof backdropOf> | null = null;
  if (kind === "fluted") {
    drawFlutedBody(ctx, env, brand, canvasW, canvasH, rect, S, px, shift);
  } else {
    backdrop = backdropOf(ctx, env, canvasW, canvasH, rect, g.blur * S * px, px);
    ctx.drawImage(backdrop.blurred, backdrop.sx / px, backdrop.sy / px, backdrop.w / px, backdrop.h / px);
  }

  // 2. Преломление у края: слабо размытый фон, чуть увеличенный, слоями с затуханием к центру
  if (kind === "frosted" && style === "slab" && rimCfg.refraction > 0) {
    const sharp = backdropOf(ctx, env, canvasW, canvasH, rect, g.blur * S * px * 0.3, px);
    const layers = 16;
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    for (let i = 0; i < layers; i++) {
      const bw = (rimCfg.refraction * S * (layers - i)) / layers;
      ctx.save();
      cardPath(ctx, rect, radius, smoothing);
      cardPath(ctx, { x: rect.x + bw, y: rect.y + bw, w: rect.w - bw * 2, h: rect.h - bw * 2 }, Math.max(0, radius - bw), smoothing, false);
      ctx.clip("evenodd");
      ctx.globalAlpha = 0.085 * Math.min(1.4, rimCfg.strength);
      ctx.translate(cx, cy);
      ctx.scale(1.07, 1.07);
      ctx.translate(-cx, -cy);
      ctx.drawImage(sharp.blurred, sharp.sx / px, sharp.sy / px, sharp.w / px, sharp.h / px);
      ctx.restore();
    }
  }

  if (style === "classic") {
    // Прежний вид: размытый фон, лёгкая вуаль, заливка, шум и тонкая градиентная обводка
    const classicTint: Record<GlassTone, string> = { clear: "rgba(0,0,0,0)", dark: "rgba(0,0,0,0.42)", light: "rgba(255,255,255,0.26)" };
    ctx.fillStyle = colorWithAlpha(brand.colors.bg, (g.veil ?? 0.3) * (kind === "fluted" ? 0.5 : 1) * (tone === "light" ? 0.3 : 1));
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.fillStyle = classicTint[tone];
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.fillStyle = g.fill;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    if (grain) drawNoise(ctx, env, rect, g.noise, px);
    ctx.restore();
    const ang = (g.stroke.angle * Math.PI) / 180;
    const ccx = rect.x + rect.w / 2;
    const ccy = rect.y + rect.h / 2;
    const clen = (Math.abs(Math.cos(ang)) * rect.w + Math.abs(Math.sin(ang)) * rect.h) / 2;
    const cg = ctx.createLinearGradient(ccx - Math.cos(ang) * clen, ccy - Math.sin(ang) * clen, ccx + Math.cos(ang) * clen, ccy + Math.sin(ang) * clen);
    cg.addColorStop(0, g.stroke.from);
    cg.addColorStop(1, g.stroke.to);
    ctx.save();
    ctx.lineWidth = Math.max(1 / px, g.strokeWidth * S);
    ctx.strokeStyle = cg;
    const ci = ctx.lineWidth / 2;
    cardPath(ctx, { x: rect.x + ci, y: rect.y + ci, w: rect.w - ci * 2, h: rect.h - ci * 2 }, Math.max(0, radius - ci), smoothing);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 3. Тон: обесцвечиваем фон и тонируем
  ctx.save();
  ctx.globalCompositeOperation = "saturation";
  ctx.fillStyle = `rgba(128,128,128,${t.desat})`;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
  ctx.fillStyle = colorWithAlpha(brand.colors.bg, (g.veil ?? 0.3) * (kind === "fluted" ? 0.5 : 0.35) * (tone === "light" ? 0 : 1));
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.fillStyle = t.tint;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.fillStyle = g.fill;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  // 4. Блик по диагонали и лёгкое затемнение противоположного угла
  const sheen = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w * 0.8, rect.y + rect.h * 0.9);
  sheen.addColorStop(0, `rgba(255,255,255,${t.sheen})`);
  sheen.addColorStop(0.5, `rgba(255,255,255,${t.sheen * 0.12})`);
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  const shade = ctx.createLinearGradient(rect.x + rect.w, rect.y + rect.h, rect.x + rect.w * 0.3, rect.y + rect.h * 0.3);
  shade.addColorStop(0, `rgba(0,0,0,${tone === "light" ? 0.05 : 0.16})`);
  shade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  // Толстое стекло гладкое: зерно на нём не рисуем (оно остаётся только у «классики» и у фона)

  // 5. Кромка: свечение внутрь слоями и яркая тонкая линия по краю
  const rimGrad = (a: number) => {
    const grad = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h);
    grad.addColorStop(0, `rgba(235,255,240,${Math.min(1, a)})`);
    grad.addColorStop(0.3, `rgba(220,255,230,${a * 0.3})`);
    grad.addColorStop(0.65, `rgba(220,255,230,${a * 0.14})`);
    grad.addColorStop(1, `rgba(220,255,230,${a * 0.8})`);
    return grad;
  };
  const k = rimCfg.strength * t.rim;
  const w0 = rimCfg.width * S;
  // Много тонких слоёв с малой прозрачностью: свечение затухает плавно, без видимых ступеней
  const glowLayers: [number, number][] = Array.from({ length: 16 }, (_, i) => [10 - (i * 7.2) / 15, 0.02]);
  for (const [mult, a] of glowLayers) {
    ctx.lineWidth = w0 * mult * 2;
    ctx.strokeStyle = rimGrad(a * k);
    cardPath(ctx, rect, radius, smoothing);
    ctx.stroke();
  }
  ctx.restore();

  // Яркая линия точно по краю
  ctx.save();
  ctx.lineWidth = Math.max(1 / px, w0 * 0.55);
  ctx.strokeStyle = rimGrad(0.95 * k);
  const inset = ctx.lineWidth / 2;
  cardPath(ctx, { x: rect.x + inset, y: rect.y + inset, w: rect.w - inset * 2, h: rect.h - inset * 2 }, Math.max(0, radius - inset), smoothing);
  ctx.stroke();
  ctx.restore();

  // Тонкая обводка из токенов поверх
  const a = (g.stroke.angle * Math.PI) / 180;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const len = (Math.abs(Math.cos(a)) * rect.w + Math.abs(Math.sin(a)) * rect.h) / 2;
  const gx = Math.cos(a) * len;
  const gy = Math.sin(a) * len;
  const stroke = ctx.createLinearGradient(cx - gx, cy - gy, cx + gx, cy + gy);
  stroke.addColorStop(0, g.stroke.from);
  stroke.addColorStop(1, g.stroke.to);
  ctx.save();
  ctx.lineWidth = Math.max(1 / px, g.strokeWidth * S);
  ctx.strokeStyle = stroke;
  const inset2 = ctx.lineWidth / 2 + w0 * 0.55;
  cardPath(ctx, { x: rect.x + inset2, y: rect.y + inset2, w: rect.w - inset2 * 2, h: rect.h - inset2 * 2 }, Math.max(0, radius - inset2), smoothing);
  ctx.stroke();
  ctx.restore();
}

/** Диагональный блик, пробегающий по карточке. pos от -0.4 до 1.4: вне карточки блика не видно. */
export function drawSheenSweep(ctx: Ctx, rect: Rect, radius: number, smoothing: number, pos: number, strength = 1): void {
  if (pos <= -0.35 || pos >= 1.35) return;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const L = Math.hypot(rect.w, rect.h);
  ctx.save();
  cardPath(ctx, rect, radius, smoothing);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(0.62);
  const x = (pos - 0.5) * L * 1.15;
  const bw = L * 0.12;
  const g = ctx.createLinearGradient(x - bw, 0, x + bw, 0);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.42, `rgba(255,255,255,${0.1 * strength})`);
  g.addColorStop(0.5, `rgba(255,255,255,${0.26 * strength})`);
  g.addColorStop(0.58, `rgba(255,255,255,${0.1 * strength})`);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(x - bw, -L, bw * 2, L * 2);
  ctx.restore();
}

/** Совместимость: матовое стекло. */
export const drawFrosted = (ctx: Ctx, env: RenderEnv, brand: BrandTokens, canvasW: number, canvasH: number, rect: Rect, radius: number, S: number, px: number) =>
  drawGlass(ctx, env, brand, canvasW, canvasH, rect, radius, S, px, "frosted");

export type BackgroundStyle = "glow" | "blobs" | "none";

function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const m = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `#${[m(ar, br), m(ag, bg), m(ab, bb)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Четыре цвета пятен: из brand.ui.blobs для основного акцента, иначе производные от выбранного. */
export function blobPalette(brand: BrandTokens, accent?: string): string[] {
  const base = accent && isHex(accent) ? accent : brand.colors.primary;
  const own = brand.ui?.blobs?.filter(isHex) ?? [];
  if (own.length >= 4 && base.toLowerCase() === brand.colors.primary.toLowerCase()) return own.slice(0, 4);
  return [base, mixHex(base, "#ffffff", 0.55), mixHex(base, "#000000", 0.45), mixHex(base, brand.ui?.blobs?.[3] ?? "#00d68f", 0.55)];
}

/**
 * Фон «пятна»: большие размытые формы акцентного цвета медленно перетекают друг в друга.
 * phase от 0 до 1 сдвигает форму по замкнутой траектории (0 и 1 совпадают), поэтому та же функция
 * годится для анимации. Без ctx.filter: пятна это радиальные градиенты на эллипсах.
 */
export function drawBlobsBackground(ctx: Ctx, brand: BrandTokens, W: number, H: number, accent?: string, phase = 0): void {
  const c = brand.colors;
  // Основа темнее обычного фона: пятна на ней дают глубину, а не серую дымку
  const base = ctx.createLinearGradient(0, 0, W * 0.4, H);
  base.addColorStop(0, mixHex(c.bg, "#000000", 0.6));
  base.addColorStop(1, mixHex(c.surface, "#000000", 0.5));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  if (!brand.effects.glowAllowed) return;

  const k = brand.effects.glow?.intensity ?? 0.7;
  const pal = blobPalette(brand, accent);
  const big = Math.max(W, H);
  const TAU = Math.PI * 2;
  // x, y в долях, радиус в долях большей стороны, сжатие, поворот, альфа, фаза и размах движения
  const defs = [
    { x: 0.12, y: 0.1, r: 0.78, sq: 0.8, rot: 0.5, a: 0.85, ph: 0, amp: 0.1 },
    { x: 0.95, y: 0.32, r: 0.5, sq: 0.7, rot: -0.7, a: 0.6, ph: 0.25, amp: 0.12 },
    { x: 0.45, y: 1.02, r: 0.85, sq: 0.6, rot: 0.2, a: 0.95, ph: 0.5, amp: 0.09 },
    { x: 0.72, y: 0.72, r: 0.42, sq: 0.85, rot: 1.1, a: 0.42, ph: 0.75, amp: 0.14 },
  ];
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  defs.forEach((d, i) => {
    const t = (phase + d.ph) * TAU;
    const cx = (d.x + Math.cos(t) * d.amp) * W;
    const cy = (d.y + Math.sin(t) * d.amp * 0.8) * H;
    const r = d.r * big * (1 + 0.08 * Math.sin(t + i));
    const color = pal[i % pal.length];
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(d.rot + Math.sin(t) * 0.25);
    ctx.scale(1, d.sq);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    const a = d.a * Math.min(1.3, k);
    g.addColorStop(0, colorWithAlpha(color, a));
    g.addColorStop(0.35, colorWithAlpha(color, a * 0.62));
    g.addColorStop(0.7, colorWithAlpha(color, a * 0.2));
    g.addColorStop(1, colorWithAlpha(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  });
  ctx.restore();
}

/**
 * Фон по умолчанию, когда картинка не выбрана. Стиль сайта gamepush.com: графит с мягким
 * свечением цвета акцента и диагональными неоновыми лучами. Сила свечения в brand.effects.glow.
 */
export function drawDefaultBackground(ctx: Ctx, brand: BrandTokens, W: number, H: number, S: number, accent?: string, style: BackgroundStyle = "glow", phase = 0): void {
  if (style === "blobs") return drawBlobsBackground(ctx, brand, W, H, accent, phase);
  const c = brand.colors;
  if (style === "none") {
    const flat = ctx.createLinearGradient(0, 0, W * 0.5, H);
    flat.addColorStop(0, c.bg);
    flat.addColorStop(1, c.surface);
    ctx.fillStyle = flat;
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const grad = ctx.createLinearGradient(0, 0, W * 0.5, H);
  grad.addColorStop(0, c.bg);
  grad.addColorStop(1, c.surface);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  if (!brand.effects.glowAllowed) return;
  const glow = accent && isHex(accent) ? accent : c.primary;
  const k = brand.effects.glow?.intensity ?? 0.5;
  const streaks = brand.effects.glow?.streaks ?? 3;
  const big = Math.max(W, H);

  // Мягкие пятна света в углах
  const spot = (x: number, y: number, r: number, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colorWithAlpha(glow, a));
    g.addColorStop(1, colorWithAlpha(glow, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  spot(W * 0.1, H * 1.02, big * 0.75, 0.34 * k);
  spot(W * 0.95, H * 0.04, big * 0.55, 0.2 * k);

  // Диагональные лучи снизу слева вверх вправо
  const px = ctx.getTransform ? ctx.getTransform().a : 1;
  const len = Math.hypot(W, H) * 1.3;
  for (let i = 0; i < streaks; i++) {
    const t = streaks === 1 ? 0.5 : i / (streaks - 1);
    const along = (t - 0.5) * 0.9;
    ctx.save();
    ctx.translate(W * (0.5 + along * 0.55), H * (0.5 - along * 0.2));
    ctx.rotate(-0.62);
    const g = ctx.createLinearGradient(-len / 2, 0, len / 2, 0);
    g.addColorStop(0, colorWithAlpha(glow, 0));
    g.addColorStop(0.45, colorWithAlpha(glow, 0.85 * k));
    g.addColorStop(0.6, colorWithAlpha(glow, 0.2 * k));
    g.addColorStop(1, colorWithAlpha(glow, 0));
    ctx.shadowColor = glow;
    ctx.shadowBlur = 28 * S * px;
    ctx.fillStyle = g;
    const thick = (i === 1 ? 7 : 3.5) * S;
    ctx.fillRect(-len / 2, -thick / 2, len, thick);
    ctx.restore();
  }
}

/** Картинка «cover»: заполняет рамку целиком, лишнее обрезается по центру. */
export function drawCover(ctx: Ctx, img: any, r: Rect, scale = 1, dx = 0, dy = 0): void {
  const iw = img.width ?? img.naturalWidth;
  const ih = img.height ?? img.naturalHeight;
  if (!iw || !ih) return;
  const k = Math.max(r.w / iw, r.h / ih) * scale;
  const w = iw * k;
  const h = ih * k;
  ctx.drawImage(img, r.x + (r.w - w) / 2 + dx * r.w, r.y + (r.h - h) / 2 + dy * r.h, w, h);
}

/**
 * Фон «cover» с масштабом и сдвигом. Края никогда не открываются: dx, dy от -1 до 1
 * двигают картинку в пределах запаса (положительные значения сдвигают картинку вправо и вниз).
 */
export function drawCoverFocus(ctx: Ctx, img: any, r: Rect, scale = 1, dx = 0, dy = 0): void {
  const iw = img.width ?? img.naturalWidth;
  const ih = img.height ?? img.naturalHeight;
  if (!iw || !ih) return;
  const k = Math.max(r.w / iw, r.h / ih) * Math.max(1, scale);
  const w = iw * k;
  const h = ih * k;
  const cl = (v: number) => Math.max(-1, Math.min(1, v));
  ctx.drawImage(img, r.x - ((w - r.w) / 2) * (1 - cl(dx)), r.y - ((h - r.h) / 2) * (1 - cl(dy)), w, h);
}

/** Рамка непрозрачной части картинки в её пикселях: пустые поля у объекта обрезаем, чтобы он вставал крупно. */
export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const MODEL_SIZE = 2048;
const boundsCache = new WeakMap<object, Bounds | null>();
export function opaqueBounds(env: { createCanvas(w: number, h: number): any }, img: any): Bounds | null {
  if (!img || typeof img !== "object") return null;
  if (boundsCache.has(img)) return boundsCache.get(img) ?? null;
  let out: Bounds | null = null;
  try {
    const iw = img.width ?? img.naturalWidth;
    const ih = img.height ?? img.naturalHeight;
    if (iw && ih) {
      const k = Math.min(1, 512 / Math.max(iw, ih));
      const sw = Math.max(1, Math.round(iw * k));
      const sh = Math.max(1, Math.round(ih * k));
      const cv = env.createCanvas(sw, sh);
      const cx = cv.getContext("2d");
      cx.drawImage(img, 0, 0, sw, sh);
      const d = cx.getImageData(0, 0, sw, sh).data;
      let peak = 0;
      for (let i = 3; i < d.length; i += 4) peak = Math.max(peak, d[i]);
      const threshold = Math.min(48, peak * 0.2);
      let x0 = sw, y0 = sh, x1 = -1, y1 = -1;
      for (let y = 0; y < sh; y++)
        for (let x = 0; x < sw; x++)
          if (d[(y * sw + x) * 4 + 3] > threshold) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
      // Совсем пустая картинка или почти без полей: рисуем как есть
      if (x1 >= x0 && y1 >= y0 && (x0 || y0 || x1 < sw - 1 || y1 < sh - 1)) {
        const pad = 1;
        const bx = Math.max(0, x0 - pad), by = Math.max(0, y0 - pad);
        const bx1 = Math.min(sw, x1 + 1 + pad), by1 = Math.min(sh, y1 + 1 + pad);
        out = { x: (bx / sw) * iw, y: (by / sh) * ih, w: ((bx1 - bx) / sw) * iw, h: ((by1 - by) / sh) * ih };
      }
    }
  } catch {
    out = null;
  }
  boundsCache.set(img, out);
  return out;
}

export function modelSquare(env: { createCanvas(w: number, h: number): any }, img: any, side = MODEL_SIZE) {
  const canvas = env.createCanvas(side, side);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  drawContain(ctx, img, { x: 0, y: 0, w: side, h: side }, 1, 0, 0, "center", opaqueBounds(env, img));
  return canvas;
}

/** Преобразование drawContain в числах: src-окно картинки (crop или вся) → dest-прямоугольник в рамке. */
export interface Contain {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}
export function containRect(img: any, r: Rect, scale = 1, dx = 0, dy = 0, anchor: "center" | "bottom" | "bottom-right" = "center", crop?: Bounds | null): Contain | null {
  const iw = crop?.w ?? img.width ?? img.naturalWidth;
  const ih = crop?.h ?? img.height ?? img.naturalHeight;
  if (!iw || !ih) return null;
  const k = Math.min(r.w / iw, r.h / ih) * scale;
  const w = iw * k;
  const h = ih * k;
  const y = anchor !== "center" ? r.y + r.h - h : r.y + (r.h - h) / 2;
  const x = anchor === "bottom-right" ? r.x + r.w - w : r.x + (r.w - w) / 2;
  return { sx: crop?.x ?? 0, sy: crop?.y ?? 0, sw: iw, sh: ih, dx: x + dx * r.w, dy: y + dy * r.h, dw: w, dh: h };
}

/** Картинка «contain»: целиком в рамке. crop: рисовать только эту часть картинки (без прозрачных полей). */
export function drawContain(ctx: Ctx, img: any, r: Rect, scale = 1, dx = 0, dy = 0, anchor: "center" | "bottom" | "bottom-right" = "center", crop?: Bounds | null): void {
  const t = containRect(img, r, scale, dx, dy, anchor, crop);
  if (!t) return;
  ctx.drawImage(img, t.sx, t.sy, t.sw, t.sh, t.dx, t.dy, t.dw, t.dh);
}

/**
 * Розовый экран 3D-рамки (фото подставляется «под» рамку). Один проход по пикселям:
 * k = насколько пиксель похож на заливку #F513F3 — красный и синий намного выше зелёного,
 * с плавным включением только на достаточно ярких пикселях (тени и стекло дают k < 1).
 * Возвращает frame — рамку с обесцвеченным экраном и прозрачными «окнами»,
 * mask — белую маску экрана (альфа = насколько пиксель был розовым), bbox экрана в долях.
 * null — розового экрана в ассете нет.
 */
export interface ScreenKey {
  cuts: FrameCuts;
  frame: any;
  mask: any;
  /** Область экрана в долях картинки (0..1) */
  bbox: Rect;
}
const screenKeyCache = new WeakMap<object, ScreenKey | null>();
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
export function screenKey(env: { createCanvas(w: number, h: number): any }, img: any): ScreenKey | null {
  if (!img || typeof img !== "object") return null;
  if (screenKeyCache.has(img)) return screenKeyCache.get(img) ?? null;
  let out: ScreenKey | null = null;
  try {
    const iw = img.width ?? img.naturalWidth;
    const ih = img.height ?? img.naturalHeight;
    if (iw && ih) {
      const k = Math.min(1, 1024 / Math.max(iw, ih));
      const sw = Math.max(1, Math.round(iw * k));
      const sh = Math.max(1, Math.round(ih * k));
      const cv = env.createCanvas(sw, sh);
      const cx = cv.getContext("2d");
      cx.drawImage(img, 0, 0, sw, sh);
      const fd = cx.getImageData(0, 0, sw, sh);
      const md = cx.createImageData(sw, sh);
      const f = fd.data;
      const cuts = frameCuts(f, sw, sh);
      const m = md.data;
      let x0 = sw, y0 = sh, x1 = -1, y1 = -1, n = 0;
      for (let i = 0; i < sw * sh; i++) {
        const o = i * 4;
        const r = f[o], g = f[o + 1], b = f[o + 2], a = f[o + 3];
        const mn = Math.min(r, b);
        const kk = Math.max(0, Math.min(1, (mn - g) / Math.max(mn, 1) / 0.9)) * smoothstep(60, 140, mn);
        if (kk > 0) f[o + 1] = Math.max(g, (r + b) / 2);
        f[o + 3] = a * (1 - kk);
        m[o] = m[o + 1] = m[o + 2] = 255;
        m[o + 3] = a * kk;
        if (a * kk > 128) {
          const x = i % sw;
          const y = (i / sw) | 0;
          n++;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      if (n >= sw * sh * 0.005 && x1 >= x0 && y1 >= y0) {
        cx.putImageData(fd, 0, 0);
        const mcv = env.createCanvas(sw, sh);
        mcv.getContext("2d").putImageData(md, 0, 0);
        const frame = env.createCanvas(iw, ih);
        frame.getContext("2d").drawImage(cv, 0, 0, iw, ih);
        const mask = env.createCanvas(iw, ih);
        mask.getContext("2d").drawImage(mcv, 0, 0, iw, ih);
        out = { cuts, frame, mask, bbox: { x: x0 / sw, y: y0 / sh, w: (x1 - x0 + 1) / sw, h: (y1 - y0 + 1) / sh } };
      }
    }
  } catch {
    out = null;
  }
  screenKeyCache.set(img, out);
  return out;
}
