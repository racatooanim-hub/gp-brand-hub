import { fitFrame } from "./frameFit";
import { noticeFields, supportsDates, dateWidth, drawDates, validDate, type DateLayout } from "./dates";
import { paintMarker } from "./marker";
import { logoBadges } from "./logoBadge";
import { colorFamily, isHex, luminance } from "../color";
import type { BrandTokens } from "../tokens";
import { colorWithAlpha, cardPath, drawContain, drawCover, opaqueBounds, containRect, drawCoverFocus, drawDefaultBackground, drawGlass, drawNoise, drawSheenSweep, screenKey, type Rect } from "./paint";
import { DEFAULT_MOTION, countText, motionAt, splitCount, type MotionState } from "./motion";
import { isHangingWord, typograph } from "./typograph";
import { BG_THEMES, DECOR_COLORS, themeOf, themedBrand } from "./theme";
import { objectsForFormat } from "./objectFormats";
import {
  backgroundCrop, layoutClassOf,
  type Align,
  type BackgroundCrop,
  type AssetRef,
  type Box,
  type DecorColor,
  type DecorItem,
  type DecorSlot,
  decorGridFor, partnerIds, slotPoint,
  type ExtraImage,
  type LogoPos,
  logoCornerOf,
  type Element,
  type FieldDef,
  type Issue,
  type Lang,
  type ListValue,
  type PostData,
  type RenderEnv,
  type RenderInput,
  type RenderResult,
  type TextItem,
  type TextValue,
} from "./types";

type Ctx = any;

// ── Доступ к данным поста ─────────────────────────────────────────────────────

export function isTranslatable(def: FieldDef): boolean {
  if (def.translatable !== undefined) return def.translatable;
  return def.type === "text" || def.type === "textarea" || def.type === "list";
}

export function textOf(data: PostData, def: FieldDef, lang: Lang): string {
  const v = data.fields[def.id] as TextValue | undefined;
  if (!v || typeof v !== "object") return "";
  const own = isTranslatable(def) ? (v[lang] ?? "") : v.ru ?? "";
  return own.trim() ? own : isTranslatable(def) ? "" : v.ru ?? "";
}

export function listOf(data: PostData, def: FieldDef, lang: Lang): string[] {
  const v = data.fields[def.id] as ListValue | undefined;
  if (!v || typeof v !== "object") return [];
  const own = isTranslatable(def) ? v[lang] : v.ru;
  return (own ?? []).map((s) => s.trim()).filter(Boolean);
}

export function assetRefOf(data: PostData, id: string): AssetRef | null {
  const v = data.fields[id] as AssetRef | undefined;
  return v && typeof v === "object" && "assetId" in v ? v : null;
}

export function logoDecorKeys(data: PostData): string[] {
  return Object.keys(data.fields).filter(key => /^logoDecor(?:-\d+)?$/.test(key) && assetRefOf(data, key)?.assetId);
}

export function accentColor(brand: BrandTokens, key: string): string {
  if (key === "primary") return brand.colors.primary;
  if (key === "white") return "#FFFFFF";
  if (key === "black") return "#000000";
  return brand.colors.product[key] ?? brand.colors.primary;
}

export function resolveColor(brand: BrandTokens, key: string, accent: string): string {
  if (isHex(key)) return key;
  const c = brand.colors;
  switch (key) {
    case "accent":
      return accentColor(brand, accent);
    case "text":
      return c.text;
    case "textMuted":
      return c.textMuted;
    case "white":
      return "#FFFFFF";
    case "black":
      return "#000000";
    case "primary":
      return c.primary;
    case "primaryDark":
      return c.primaryDark;
    case "bg":
      return c.bg;
    case "surface":
      return c.surface;
    case "surface2":
      return c.surface2;
    case "inverse":
      return c.inverse ?? c.text;
    case "onInverse":
      return c.onInverse ?? c.bg;
    default:
      return c.text;
  }
}

/** Цвет абзаца: выбор пользователя из data.colors, иначе цвет шаблона (на светлом стекле тёмный). */
function textColor(brand: BrandTokens, data: PostData, fieldId: string, templateKey: string, onLight: boolean): string {
  const own = data.colors?.[fieldId];
  if (own && own !== "auto") return resolveColor(brand, own, data.accent);
  if (onLight) {
    if (templateKey === "text") return brand.colors.light.text;
    if (templateKey === "textMuted") return colorWithAlpha(brand.colors.light.text, 0.85);
  }
  return resolveColor(brand, templateKey, data.accent);
}

function prepare(brand: BrandTokens, text: string, lang: Lang): string {
  const t = typograph(text, lang);
  return brand.type.case === "upper" ? t.toUpperCase() : t;
}

// ── Проверки данных (не зависят от холста) ───────────────────────────────────

export function checkPost(
  template: { id?: string; fields: FieldDef[]; profileLogo?: boolean },
  data: PostData,
  langs: Lang[],
  assets: Record<string, { name: string; status: string } | undefined>,
): Issue[] {
  const out: Issue[] = [];
  const fields = template.id === "service-notice" ? noticeFields(template.fields,data) : template.fields;
  for (const def of fields) {
    if (supportsDates(template.id) && data.dates?.items.length) {
      if (def.id === "unit") continue;
      if (def.id === "value") {
        data.dates.items.forEach((d,i) => {
          if (!validDate(d)) out.push({code:"required", severity:"error", field:def.id, message:`Проверьте число и месяц в дате №${i + 1}`});
        });
        continue;
      }
    }
    if (def.type === "text" || def.type === "textarea") {
      const v = data.fields[def.id] as TextValue | undefined;
      for (const lang of langs) {
        const val = (isTranslatable(def) ? v?.[lang] : v?.ru) ?? "";
        if (def.required && !val.trim()) {
          out.push(
            lang === "en" && isTranslatable(def) && (v?.ru ?? "").trim()
              ? { code: "noEnglish", severity: "warn", field: def.id, message: `Нет английской версии: «${def.label}»` }
              : { code: "required", severity: "error", field: def.id, message: `Заполните поле «${def.label}»` },
          );
        } else if (!val.trim() && lang === "en" && isTranslatable(def) && (v?.ru ?? "").trim()) {
          out.push({ code: "noEnglish", severity: "warn", field: def.id, message: `Нет английской версии: «${def.label}»` });
        }
        if (def.maxChars && val.length > def.maxChars) {
          out.push({
            code: "maxChars",
            severity: "warn",
            field: def.id,
            message: `«${def.label}» длиннее рекомендованных ${def.maxChars} символов (${val.length}, ${lang.toUpperCase()})`,
          });
        }
      }
    }
    if (def.type === "list") {
      const v = data.fields[def.id] as ListValue | undefined;
      for (const lang of langs) {
        const items = ((isTranslatable(def) ? v?.[lang] : v?.ru) ?? []).filter((s) => s.trim());
        if (def.required && items.length === 0) {
          out.push({ code: lang === "en" ? "noEnglish" : "required", severity: lang === "en" ? "warn" : "error", field: def.id, message: lang === "en" ? `Нет английской версии: «${def.label}»` : `Заполните «${def.label}»` });
        }
        if (def.maxItems && items.length > def.maxItems) {
          out.push({ code: "maxChars", severity: "warn", field: def.id, message: `В «${def.label}» больше ${def.maxItems} пунктов` });
        }
        if (def.maxChars) {
          const long = items.find((s) => s.length > def.maxChars!);
          if (long) out.push({ code: "maxChars", severity: "warn", field: def.id, message: `Пункт в «${def.label}» длиннее ${def.maxChars} символов` });
        }
      }
    }
    if (def.type === "select" && def.required && !data.fields[def.id]) {
      out.push({ code: "required", severity: "error", field: def.id, message: `Выберите «${def.label}»` });
    }
    if (template.id === "events-team" && data.composition === "full" && !data.bottomFrame && def.id === "field3") continue;
    if (def.type === "asset" || def.type === "photo") {
      const ref = assetRefOf(data, def.id);
      if (def.required && !ref?.assetId) {
        out.push({ code: "required", severity: "warn", field: def.id, message: `Не выбрано: «${def.label}»` });
      }
      if (ref?.assetId) assetApproval(ref.assetId, def.label, assets, out, def.id);
    }
  }
  if (template.profileLogo) {
    for (const key of logoDecorKeys(data)) {
      if (key !== "logoDecor") assetApproval(assetRefOf(data, key)!.assetId!, "Украшение", assets, out, key);
    }
  }
  if (data.backgroundAssetId) assetApproval(data.backgroundAssetId, "Фон", assets, out, "background");
  for (const id of partnerIds(data)) assetApproval(id, "Логотип партнёра", assets, out, "partnerLogo");
  return out;
}

function assetApproval(id: string, label: string, assets: Record<string, { name: string; status: string } | undefined>, out: Issue[], field: string) {
  const a = assets[id];
  if (!a) out.push({ code: "assetMissing", severity: "error", field, message: `${label}: ассет не найден в библиотеке` });
  else if (a.status === "archived") out.push({ code: "assetMissing", severity: "warn", field, message: `${label}: «${a.name}» лежит в архиве` });
}

// ── Отрисовка ─────────────────────────────────────────────────────────────────

interface Entry {
  dates?: DateLayout;
  field: string;
  text: string;
  /** Подсветка слов акцентным цветом: true у символов, обёрнутых в *звёздочки* */
  hl?: boolean[];
  bullet: boolean;
  family: string;
  weight: number;
  maxPx: number;
  minPx: number;
  color: string;
  maxLines?: number;
  lh: number;
  gapAfter: number;
  gapIsInner: boolean;
  /** Строка дублируется на инверсионный слой авто-контраста */
  inv?: boolean;
}

/** Слой инвертированного текста авто-контраста: после отрисовки обрезается маской и кладётся поверх. */
type InvertPass = { canvas: any; ctx: Ctx; color: string; used: boolean; textIsLight: boolean };

/** Ахроматичный цвет текста (белый/серый/чёрный) — инвертируется авто-контрастом; цветные акценты не трогаем. */
function isNeutral(color: string): boolean {
  try {
    return isHex(color) && colorFamily(color) === "neutral";
  } catch {
    return false;
  }
}

interface Placed {
  entry: Entry;
  size: number;
  lines: string[];
  /** Где каждая строка начинается в entry.text */
  starts: number[];
  /** Левый и правый край каждой строки (у строк рядом с лого уже, чем блок) */
  spans: { x0: number; x1: number }[];
}

/** Убирает *звёздочки* и запоминает, какие символы были внутри них. */
function splitHighlight(text: string): { plain: string; hl?: boolean[] } {
  if (!text.includes("*")) return { plain: text };
  let plain = "";
  const hl: boolean[] = [];
  let on = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "*") {
      on = !on;
      continue;
    }
    plain += text[i];
    hl.push(on);
  }
  return { plain, hl: hl.some(Boolean) ? hl : undefined };
}

function fontFor(entry: Entry, size: number): string {
  return `${entry.weight} ${size}px "${entry.family}", system-ui, sans-serif`;
}

function setFont(ctx: Ctx, entry: Entry, size: number, tracking: number) {
  ctx.font = fontFor(entry, size);
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${(tracking * size).toFixed(2)}px`;
}

function wrap(ctx: Ctx, text: string, maxW: number | ((lineIdx: number) => number)): string[] {
  const out: string[] = [];
  const limit = (i: number) => (typeof maxW === "number" ? maxW : maxW(i));
  for (const para of text.split("\n")) {
    const words = para.split(" ");
    let line = "";
    for (const w of words) {
      const trial = line ? `${line} ${w}` : w;
      if (!line || ctx.measureText(trial).width <= limit(out.length)) line = trial;
      else {
        out.push(line);
        line = w;
      }
    }
    out.push(line);
  }
  return out;
}

function balanceTitle(ctx: Ctx, lines: string[], widths: number[]) {
  const width = (line: string) => ctx.measureText(line).width;
  for (let i = lines.length - 1; i > 0; i--) {
    const pair = lines[i - 1] + " " + lines[i];
    let best = Math.abs(width(lines[i - 1]) - width(lines[i]));
    for (let at = pair.indexOf(" "); at >= 0; at = pair.indexOf(" ", at + 1)) {
      const left = pair.slice(0, at), right = pair.slice(at + 1);
      const a = width(left), b = width(right);
      if (a > widths[i - 1]) break;
      if (b > widths[i] || Math.abs(a - b) >= best) continue;
      lines[i - 1] = left;
      lines[i] = right;
      best = Math.abs(a - b);
    }
  }
}

function inset(r: Rect, p: number): Rect {
  return { x: r.x + p, y: r.y + p, w: Math.max(0, r.w - p * 2), h: Math.max(0, r.h - p * 2) };
}

const radiusOf = (brand: BrandTokens, r: "none" | "s" | "m" | "l" | "xl" | undefined, def: "s" | "m" | "l" | "xl", S: number) => (r === "none" ? 0 : brand.radius[r ?? def] * S);

function place(box: Box, base: Rect): Rect {
  return { x: base.x + box.x * base.w, y: base.y + box.y * base.h, w: box.w * base.w, h: box.h * base.h };
}

/** Кэш перекрашенных картинок: исходник → цвет → canvas. source-in заливает только непрозрачные пиксели. */
const tintedCache = new WeakMap<object, Map<string, any>>();

/** Одноцветная перекраска картинки с сохранением альфы (полутона и «дырки» остаются). */
function tinted(env: RenderEnv, img: any, color: string) {
  let m = tintedCache.get(img);
  if (!m) {
    m = new Map();
    tintedCache.set(img, m);
  }
  const hit = m.get(color);
  if (hit) return hit;
  const w = img.width ?? img.naturalWidth;
  const h = img.height ?? img.naturalHeight;
  if (!w || !h) return img;
  const c = env.createCanvas(w, h);
  const cx = c.getContext("2d");
  cx.drawImage(img, 0, 0);
  cx.globalCompositeOperation = "source-in";
  cx.fillStyle = color;
  cx.fillRect(0, 0, w, h);
  m.set(color, c);
  return c;
}

export function decorRect(area: Rect, slot: DecorSlot, width: number, height: number, degrees = 0): Rect {
  const angle = degrees * Math.PI / 180;
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  const bw = width * cos + height * sin;
  const bh = width * sin + height * cos;
  const k = Math.min(1, area.w / bw, area.h / bh);
  const p = slotPoint(slot, decorGridFor(area.w, area.h));
  return {
    x: area.x + (area.w - bw * k) * p.x + (bw - width) * k / 2,
    y: area.y + (area.h - bh * k) * p.y + (bh - height) * k / 2,
    w: width * k, h: height * k,
  };
}

export function slottedDecor(W: number, H: number, slot: DecorSlot, size: number, iw: number, ih: number, rotate = 0) {
  const k = size * Math.min(W, H) / Math.max(iw, ih);
  return decorRect({ x: 0, y: 0, w: W, h: H }, slot, iw * k, ih * k, rotate);
}

function placedRect(W: number, H: number, o: { slot?: DecorSlot; size: number; x?: number; y?: number; abstract?: boolean; rotate?: number }, iw: number, ih: number): Rect {
  const w = o.size * W;
  const h = (w * ih) / iw;
  if (o.slot) {
    if (o.abstract) return slottedDecor(W, H, o.slot, o.size, iw, ih, o.rotate);
    const p = slotPoint(o.slot);
    return { x: (W + 0.36 * w - w) * p.x - 0.18 * w, y: (H + 0.36 * h - h) * p.y - 0.18 * h, w, h };
  }
  return { x: (o.x ?? 0.5) * W - w / 2, y: (o.y ?? 0.5) * H - h / 2, w, h };
}

/** Поворот/отражение/прозрачность вокруг центра прямоугольника. Возвращает рамку для отрисовки (центр в 0,0). Вызывающий делает ctx.restore(). */
function objFx(ctx: Ctx, r: Rect, o: { rotate?: number; flip?: boolean; opacity?: number }): Rect {
  if (!o.rotate && !o.flip && o.opacity == null) return r;
  if (o.opacity != null) ctx.globalAlpha = Math.max(0, Math.min(1, o.opacity));
  ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
  if (o.rotate) ctx.rotate((o.rotate * Math.PI) / 180);
  if (o.flip) ctx.scale(-1, 1);
  return { x: -r.w / 2, y: -r.h / 2, w: r.w, h: r.h };
}

/** Картинка в слоте или в свободной точке. Размер: ширина в долях холста. */
function drawPlaced(
  ctx: Ctx,
  env: RenderEnv,
  img: any,
  W: number,
  H: number,
  o: { model?: boolean; slot?: DecorSlot; size: number; x?: number; y?: number; abstract?: boolean; rotate?: number; flip?: boolean; opacity?: number; color?: DecorColor },
) {
  if (o.color) img = tinted(env, img, DECOR_COLORS[o.color]);
  const b = opaqueBounds(env, img);
  const iw = b?.w ?? img.width ?? img.naturalWidth;
  const ih = b?.h ?? img.height ?? img.naturalHeight;
  if (!iw || !ih) return;
  const r = placedRect(W, H, o, o.model ? 1 : iw, o.model ? 1 : ih);
  ctx.save();
  const inner = objFx(ctx, r, o);
  if (o.model) drawContain(ctx, img, inner, 1, 0, 0, "center", b);
  else if (b) ctx.drawImage(img, b.x, b.y, b.w, b.h, inner.x, inner.y, inner.w, inner.h);
  else ctx.drawImage(img, inner.x, inner.y, inner.w, inner.h);
  ctx.restore();
}

/** Объект раскладки, выведенный в слой картинок поста (place-режим поля). */
interface PlacedObject {
  el: Extract<Element, { type: "object" }>;
  ref: AssetRef;
  img: any;
}

/**
 * Объект (рамка/модель) в заданном прямоугольнике. Если у слоя есть photoField и в рамке
 * есть розовый экран — фото рисуется «под» рамку через маску экрана; если экрана нет —
 * фото как слой «image» в этом же прямоугольнике, рамка поверх. Без img — placeholder.
 */
function drawObject(
  c: Ctx,
  env: RenderEnv,
  img: any,
  r: Rect,
  o: {
    scale: number;
    dx: number;
    dy: number;
    anchor: "center" | "bottom" | "bottom-right";
    S: number;
    brand: BrandTokens;
    label: string;
    placeholders?: boolean;
    flipY?: boolean;
    photo?: { img?: any; ref?: AssetRef | null; label: string };
  },
) {
  const key = o.photo && img ? screenKey(env, img) : null;
  const bounds = img ? opaqueBounds(env, img) : null;
  if (key && img) {
    // Рамка с розовым экраном: фото рисуется «под» рамку и видно сквозь маску экрана
    const t = containRect(img, r, o.scale, o.dx, o.dy, o.anchor, bounds);
    if (!t) return;
    const iw = img.width ?? img.naturalWidth;
    const ih = img.height ?? img.naturalHeight;
    // Экран в координатах dest: доли картинки → пиксели src-окна → dest
    const screen: Rect = {
      x: t.dx + ((key.bbox.x * iw - t.sx) * t.dw) / t.sw,
      y: t.dy + ((key.bbox.y * ih - t.sy) * t.dh) / t.sh,
      w: ((key.bbox.w * iw) * t.dw) / t.sw,
      h: ((key.bbox.h * ih) * t.dh) / t.sh,
    };
    const pImg = o.photo?.img;
    if (pImg) {
      const off = env.createCanvas(Math.max(1, Math.ceil(t.dw)), Math.max(1, Math.ceil(t.dh)));
      const oc = off.getContext("2d");
      if (o.flipY) {
        oc.translate(0, 2 * (screen.y - t.dy) + screen.h);
        oc.scale(1, -1);
      }
      drawCover(oc, pImg, { x: screen.x - t.dx, y: screen.y - t.dy, w: screen.w, h: screen.h }, o.photo?.ref?.scale || 1, o.photo?.ref?.dx || 0, o.photo?.ref?.dy || 0);
      if (o.flipY) oc.setTransform(1, 0, 0, 1, 0, 0);
      env.photoMask?.(off, key.mask, t);
      oc.globalCompositeOperation = "destination-in";
      oc.drawImage(key.mask, t.sx, t.sy, t.sw, t.sh, 0, 0, off.width, off.height);
      c.drawImage(off, t.dx, t.dy);
    } else if (o.placeholders) {
      placeholder(c, screen, o.photo?.label ?? "Фото", o.S, o.brand);
    }
    c.drawImage(key.frame, t.sx, t.sy, t.sw, t.sh, t.dx, t.dy, t.dw, t.dh);
    return;
  }
  if (o.photo) {
    // Рамки нет или в ней нет розового экрана: фото — как слой «image», рамка — обычным объектом поверх
    const pImg = o.photo.img;
    const pRef = o.photo.ref;
    const radius = radiusOf(o.brand, "l", "l", o.S);
    if (pImg) {
      c.save();
      cardPath(c, r, radius);
      c.clip();
      c.fillStyle = o.brand.colors.surface2;
      c.fillRect(r.x, r.y, r.w, r.h);
      drawCover(c, pImg, r, pRef?.scale || 1, pRef?.dx || 0, pRef?.dy || 0);
      c.restore();
      c.save();
      cardPath(c, r, radius);
      c.lineWidth = Math.max(1, 1.5 * o.S);
      c.strokeStyle = colorWithAlpha("#FFFFFF", 0.18);
      c.stroke();
      c.restore();
    } else if (o.placeholders) {
      placeholder(c, r, o.photo.label, o.S, o.brand);
    }
    if (img) drawContain(c, img, r, o.scale, o.dx, o.dy, o.anchor, bounds);
    else if (!pImg && o.placeholders) placeholder(c, r, o.label, o.S, o.brand);
    return;
  }
  if (img) drawContain(c, img, r, o.scale, o.dx, o.dy, o.anchor, bounds);
  else if (o.placeholders) placeholder(c, r, o.label, o.S, o.brand);
}

function eventFrame(input: RenderInput, env: RenderEnv, img: any, ref: AssetRef, W:number, H:number, slot?: Rect) {
  if (input.template.id !== "events-team" || !img) return;
  const key = screenKey(env,img);
  const bounds = opaqueBounds(env,img);
  return fitFrame(W,H,(bounds?.w ?? img.width)/(bounds?.h ?? img.height),key?.cuts ?? {},ref,input.data.composition === "full",slot);
}

/** Абстракции набора и картинки поста одного слоя: набор первым, свои картинки поверх него */
function drawLayerImages(ctx: Ctx, env: RenderEnv, input: RenderInput, W: number, H: number, front: boolean, objects?: { list: PlacedObject[]; S: number; brand: BrandTokens }) {
  const { data, template } = input;
  if (template.solidBg && !template.noDecor && data.decorOn !== false) {
    for (const it of (input.decor ?? []) as DecorItem[]) {
      const ov = data.decor?.[it.id];
      if (it.enabled === false || ov?.on === false) continue;
      if ((it.layer ?? "back") !== (front ? "front" : "back")) continue;
      const img = input.images[it.assetId];
      if (img) drawPlaced(ctx, env, img, W, H, { slot: ov?.slot ?? it.slot, size: ov?.size ?? it.size, abstract: true, rotate: it.rotate, flip: it.flip, opacity: it.opacity, color: ov?.color ?? it.color });
    }
  }
  for (const ex of (data.extras ?? []) as ExtraImage[]) {
    if (!!ex.front !== front) continue;
    const img = input.images[ex.assetId];
    if (img) drawPlaced(ctx, env, img, W, H, { abstract: input.assets[ex.assetId]?.category === "abstract", model: input.assets[ex.assetId]?.category === "3d", slot: ex.slot, x: ex.x, y: ex.y, size: ex.size, rotate: ex.rotate, flip: ex.flip, opacity: ex.opacity, color: ex.color });
  }
  for (const p of objects?.list ?? []) {
    if (!!p.ref.front !== front || !p.img) continue;
    let img = p.img;
    if (p.ref.color) img = tinted(env, img, DECOR_COLORS[p.ref.color]);
    const b = opaqueBounds(env, img);
    const iw = b?.w ?? img.width ?? img.naturalWidth;
    const ih = b?.h ?? img.height ?? img.naturalHeight;
    if (!iw || !ih) continue;
    const pl = p.ref.place!;
    const fDef = template.fields.find((f) => f.id === p.el.field);
    const category = input.assets[p.ref.assetId ?? ""]?.category ?? fDef?.category;
    const model = category === "3d";
    const r = placedRect(W, H, { abstract: category === "abstract", rotate: p.ref.rotate, slot: pl.mode === "slot" ? pl.slot : undefined, x: pl.x, y: pl.y, size: pl.size }, model ? 1 : iw, model ? 1 : ih);
    const pRef = p.el.photoField ? assetRefOf(data, p.el.photoField) : null;
    const pImg = pRef?.assetId ? input.images[pRef.assetId] : undefined;
    const pDef = p.el.photoField ? template.fields.find((f) => f.id === p.el.photoField) : undefined;
    ctx.save();
    const frame = p.el.photoField && eventFrame(input,env,img,p.ref,W,H,r);
    const inner = objFx(ctx, frame ? frame.rect : r, p.ref);
    if (frame && frame.flipY) {
      ctx.translate(0, 2*inner.y+inner.h);
      ctx.scale(1,-1);
    }
    drawObject(ctx, env, img, inner, {
      scale: 1,
      dx: 0,
      dy: 0,
      anchor: "center",
      S: objects!.S,
      brand: objects!.brand,
      label: fDef?.label ?? "Объект",
      placeholders: false,
      flipY: !!frame && frame.flipY,
      photo: p.el.photoField ? { img: pImg, ref: pRef, label: pDef?.label ?? "Фото" } : undefined,
    });
    ctx.restore();
  }
}

export function renderPost(ctx: Ctx, env: RenderEnv, input: RenderInput): RenderResult {
  const { format, lang } = input;
  const data = objectsForFormat(input.data, format.id);
  input = { ...input, data };
  const notice = input.template.id === "service-notice";
  const template = notice ? {...input.template, fields:noticeFields(input.template.fields,data)} : input.template;
  // Плоский фон: палитра берётся из выбранного цвета (по умолчанию чёрный)
  const theme = template.solidBg ? themeOf(data) : null;
  const brand = theme ? themedBrand(input.brand, theme) : input.brand;
  const issues: Issue[] = [];
  const W = format.width ?? 1080;
  const H = format.height ?? 1080;
  const px = input.scale ?? 1;
  const S = Math.max(0.45, Math.min(1.8, W / 1080));
  const canvasW = Math.round(W * px);
  const canvasH = Math.round(H * px);

  ctx.setTransform(px, 0, 0, px, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Анимация: состояние на момент time (без time пост рисуется статично)
  const ms: MotionState | null = input.time !== undefined && data.motion?.presets.length ? motionAt(input.motionConfig ?? DEFAULT_MOTION, data.motion, input.time) : null;

  // 1. Фон
  ctx.fillStyle = brand.colors.bg;
  ctx.fillRect(0, 0, W, H);
  const bgImg = data.backgroundAssetId ? input.images[data.backgroundAssetId] : undefined;
  // Белый и чёрный акцент для фона не подходят: пятна и лучи остаются фирменного цвета
  const bgAccent = data.accent === "white" || data.accent === "black" ? "primary" : data.accent;
  const bgStyle = data.bgStyle ?? brand.effects.background ?? "glow";
  // Дрейф: фон мягко дышит (приближение с лёгким растяжением), сверху плавают размытые пятна света
  const drift = ms?.drift && (bgImg || bgStyle !== "none") ? ms.drift : null;
  if (drift) {
    ctx.save();
    ctx.translate(W / 2 + drift.dx * W, H / 2 + drift.dy * H);
    ctx.scale(drift.kx, drift.ky);
    ctx.translate(-W / 2, -H / 2);
  }
  const bgCrop = bgImg ? backgroundCrop(data, format.id) : null;
  if (bgImg && bgCrop) {
    drawCoverFocus(ctx, bgImg, { x: 0, y: 0, w: W, h: H }, bgCrop.bgScale, bgCrop.bgDx, bgCrop.bgDy);
  }
  else if (!theme || bgStyle !== "none") drawDefaultBackground(ctx, brand, W, H, S, accentColor(brand, bgAccent), bgStyle, drift ? drift.phase : input.phase ?? 0);
  if (drift) {
    ctx.restore();
    drawFloatingBlobs(ctx, W, H, drift.phase, drift.strength, accentColor(brand, bgAccent));
  }

  // Маска мест картинки-фона, где базовый текст сливается с ней, и слой для его инвертированных копий
  const textIsLight = luminance(brand.colors.text) > 0.5;
  const contrastMask = bgImg && bgCrop && data.autoContrast !== false
    ? contrastMaskFor(env, bgImg, { x: 0, y: 0, w: W, h: H }, bgCrop, drift, canvasW, canvasH, px, textIsLight)
    : null;
  let invertPass: InvertPass | null = null;
  if (contrastMask) {
    const canvas = env.createCanvas(canvasW, canvasH);
    const ic = canvas.getContext("2d") as Ctx;
    ic.setTransform(px, 0, 0, px, 0, 0);
    ic.textBaseline = "alphabetic";
    invertPass = { canvas, ctx: ic, color: textIsLight ? BG_THEMES.light.text : "#FFFFFF", used: false, textIsLight };
  }
  const grainOn = data.grainOn !== false;
  if (grainOn) drawNoise(ctx, env, { x: 0, y: 0, w: W, h: H }, brand.effects.grain, px);

  const layouts = (template.compositions?.find((c) => c.id === data.composition) ?? template.compositions?.[0])?.layouts ?? template.layouts;
  const layout = layouts[format.id] ?? layouts[layoutClassOf(format)] ?? template.layouts[format.id] ?? template.layouts[layoutClassOf(format)];
  if (!layout) {
    issues.push({ code: "overflow", severity: "error", message: `У шаблона нет раскладки для формата «${format.title}»` });
    return { issues };
  }
  const safeIn = format.safe ?? { top: H * 0.05, right: W * 0.05, bottom: H * 0.05, left: W * 0.05 };
  const full: Rect = { x: 0, y: 0, w: W, h: H };
  const safe: Rect = { x: safeIn.left, y: safeIn.top, w: W - safeIn.left - safeIn.right, h: H - safeIn.top - safeIn.bottom };
  const pad = (layout.pad ?? 0.045) * W;
  const tracking = brand.type.tracking;
  const fieldDef = (id: string) => template.fields.find((f) => f.id === id);

  let card: Rect | null = null;
  // У карточки «по тексту» вложенные элементы раскладываются от её исходной высоты (как при замере),
  // иначе отступ под бейдж ужимается вместе с карточкой и текст наезжает на бейдж
  let cardBase: Rect | null = null;
  const baseFor = (parent?: "card"): Rect => (parent === "card" && card ? inset(cardBase ?? card, pad) : safe);

  // Зеркало: объект справа, текст слева. Зеркалим только свободные элементы широких раскладок, вложенное в карточку остаётся как есть
  // По умолчанию (mirror не задан) объект справа, текст слева
  const mirror = data.mirror !== false && !!template.mirrorable && (layoutClassOf(format) === "wide" || layoutClassOf(format) === "banner");
  const vertical = template.solidBg && H > W && !template.profileLogo && data.verticalFit !== false;
  const lowerEvent = template.id === "events-team" && data.composition === "full";
  const eventRef = template.id === "events-team" && (!lowerEvent || data.bottomFrame) ? assetRefOf(data,"field3") : null;
  const eventImg = eventRef?.assetId && input.images[eventRef.assetId];
  const wideCut = W > H && eventImg && !eventRef?.place && Math.abs(eventRef?.rotate ?? 0) <= 20
    ? screenKey(env,eventImg)?.cuts.x : undefined;
  const promo = supportsDates(template.id);
  const model = promo ? assetRefOf(data,"model") : null;
  const rightDates = promo && format.id === "wide" && data.dates?.items.length && data.dates.wideRight;
  const flowDates = ((notice && !data.fields.value) || (promo && data.dates?.items.length)) && !rightDates && data.dateLayout !== "template";
  const compactDates = flowDates && data.dateLayout === "compact";
  const modelInLayout = model?.assetId && !model.place;
  const sources = promo && !model?.assetId
    ? layout.elements.filter(el => el.type !== "object" || el.field !== "model")
    : layout.elements;
  const mapped = sources.map((source): Element => {
    let el = mirror ? mirrorElement(source) : source;
    if (notice && (data.dates || data.fields.value) && el.type === "stack") {
      const wide = format.id === "wide";
      const combined = el.items.some(i => i.field === "title");
      el = {...el, items:el.items.flatMap((i): TextItem[] => i.field !== "date" ? [i] : [
        {...i,field:"value",size:{max:wide ? 0.17 : combined ? 0.3 : 0.34,min:wide ? 0.06 : 0.07}},
        {field:"unit",role:"text",weight:500,size:wide ? {max:0.036,min:0.03} : {max:0.06,min:0.04},color:"text",maxLines:2},
      ])};
    }
    if (rightDates && !("parent" in el && el.parent)) {
      if (el.type === "stack") {
        const title = el.items.some(i => i.field === "title");
        const values = el.items.some(i => i.field === "value");
        if (title || values) {
          // Диагональ по безопасной зоне. Раздельные полосы оставляют зазор даже у длинного заголовка.
          const box = title ? {x:0,y:0,w:0.66,h:0.52} : {x:0.47,y:0.56,w:0.53,h:0.44};
          const items = el.items.map(item => item.field === "title"
            ? {...item,size:{...item.size,max:0.076}} : item);
          return {...el,box,noLogoBox:box,items,valign:title ? "top" : "bottom",align:title ? "left" : "right"};
        }
      }
      if (el.type === "object" && el.field === "model" && modelInLayout) {
        return {...el,abs:true,anchor:"bottom",box:{x:0,y:0.56,w:0.45,h:0.44}};
      }
    }
    if (wideCut && el.type === "stack" && !el.parent) {
      const left = (wideCut.side < 0) !== !!eventRef?.flip;
      const box = {x:left ? 0.54 : 0, y:lowerEvent ? 0.25 : 0, w:0.46, h:0.75};
      return {...el,box,noLogoBox:box,valign:lowerEvent ? "bottom" : "top",logoAvoid:lowerEvent ? "bottom" : "top",
        items:el.items.map(item => ({...item,size:{...item.size,max:Math.min(item.size.max,0.07)},maxLines:Math.max(item.maxLines ?? 1,5)}))};
    }
    if (lowerEvent) {
      // Для широкого формата в старых шаблонах есть только верхняя раскладка.
      if (el.type === "stack" && el.valign === "top") {
        return {...el, valign:"bottom", logoAvoid:"bottom", noLogoBox:undefined, box:{...el.box,y:1-el.box.h}};
      }
      if ((el.type === "image" && el.field === "photo") || (el.type === "object" && el.photoField === "photo")) {
        if (data.bottomFrame && assetRefOf(data,"field3")?.assetId) {
          return {type:"object",field:"field3",photoField:"photo",abs:true,box:{x:0,y:0,w:1,h:0.64}};
        }
        return {type:"image",field:"photo",abs:true,box:{x:0,y:0,w:1,h:1},radius:"none",fadeBottom:0.62,storyFill:false};
      }
    }
    if (vertical && !(promo && data.dates?.items.length) && el.type === "stack" && !el.parent && el.box.y > 0) {
      return {...el, items:el.items.map(item => item.size && item.size.max > 0.225
        ? {...item,size:{...item.size,max:Math.max(item.size.min,0.225)}} : item)};
    }
    if (el.type === "image" && el.frameField && assetRefOf(data, el.frameField)?.assetId) {
      return { type: "object", field: el.frameField, photoField: el.field, box: el.box, abs: el.abs, parent: el.parent, storyFill: el.storyFill };
    }
    return el;
  });

  const arranged = layoutClassOf(format) === "wide" && !wideCut && !lowerEvent && !rightDates
    ? wideColumn(mapped, (field) => {
        const ref = assetRefOf(data, field);
        return ref?.assetId ? !ref.place : !!input.placeholders && !!fieldDef(field)?.required;
      }, (field) => String((data.fields[field] as { ru?: string } | undefined)?.ru ?? "").length <= 6,
      data.logoOn === false ? undefined : data.logoPos)
    : mapped;

  const elements = compactDates ? arranged.map((el): Element => {
    if (el.type !== "stack" || el.parent) return el;
    const items = el.items.map(i => {
      if (i.field === "title") return {...i, gapAfter: 0.008};
      if (i.field !== "date" && i.field !== "value") return i;
      const limit = layoutClassOf(format) === "wide" ? 0.094 : data.dates ? 0.18 : 0.12;
      return {...i, size: {...i.size, max: Math.max(i.size.min, Math.min(i.size.max, limit))}};
    });
    return {...el, items};
  }) : arranged;

  // Объекты в place-режиме рисуются слоем картинок поста, а не в раскладке
  const placedObjects: PlacedObject[] = mapped
    .filter((e): e is Extract<Element, { type: "object" }> => e.type === "object")
    .map((el) => {
      const ref = assetRefOf(data, el.field);
      return { el, ref: ref!, img: ref?.assetId ? input.images[ref.assetId] : undefined };
    })
    .filter((p) => !!p.ref?.place);
  const layerObjects = { list: placedObjects, S, brand };

  env.layerStart?.("back");
  drawLayerImages(ctx, env, input, W, H, false, layerObjects);

  const partners = partnerIds(data);
  const logoHidden = data.logoOn === false && !partners.length;
  const inlineMode = (data.logoMode ?? "inline") === "inline";
  const badgeCorner = !inlineMode && theme ? data.badgeCorner : undefined;
  const corner: LogoPos = badgeCorner ?? (theme ? logoCornerOf(data) : "tl");
  const logoEl = elements.find((e): e is Extract<Element, { type: "logo" }> => e.type === "logo");
  const themedLogo = !template.profileLogo && !!theme && !logoHidden && !!logoEl && !logoEl.parent;
  // Единый модуль отступа: шаг сетки бренда (32 px на холсте 1080), одинаков между лого и текстом
  const logoGap = (brand.grid?.spacing?.[5] ?? 32) * S;
  const isAnchor = (e: Extract<Element, { type: "stack" }>) => !!theme && !e.parent && e.logoAvoid === "top" && e.valign === "top";
  const textBoxOf = (e: Extract<Element, { type: "stack" }>): Box => {
    if (theme) return isAnchor(e) ? e.noLogoBox ?? e.box : e.box;
    return e.noLogoBox && logoHidden ? e.noLogoBox : e.box;
  };
  const alignOf = (e: Extract<Element, { type: "stack" }>): Align => rightDates && e.align ? e.align : (template.alignOptions?.includes(data.align as Align) ? data.align : null) ?? e.align ?? template.defaultAlign ?? "left";
  const probeStack = (e: Extract<Element, { type: "stack" }>, box: Rect, avoid: Rect | null) => {
    const probe: { total: number; capOffset?: number; tail?: number } = { total: 0 };
    drawStack(ctx, env, brand, template.fields, data, lang, input, box, e.items, e.gap * W, e.valign, alignOf(e), W, tracking, format.minFont ?? null, [], S, false, probe, undefined, isAnchor(e), avoid);
    const startY = (e.valign === "middle" ? box.y + (box.h - probe.total) / 2 : e.valign === "bottom" ? box.y + box.h - probe.total : box.y) - (probe.capOffset ?? 0);
    return { total: probe.total, tail: probe.tail ?? 0, top: startY, glyphTop: startY + (probe.capOffset ?? 0) };
  };

  const ownLogo = data.logoOn === false ? undefined : (theme && input.logos[theme.logo]) || (logoEl ? input.logos[logoEl.item] : undefined);
  const partnerImages = logoEl && !logoEl.parent ? partners.map(id => input.images[id]).filter(Boolean) : [];
  const fitLogo = (img: any, maxW: number, maxH: number) => {
    const iw = img.width ?? img.naturalWidth;
    const ih = img.height ?? img.naturalHeight;
    if (!iw || !ih) return null;
    const k = Math.min(maxW / iw, maxH / ih);
    return { img, w: iw * k, h: ih * k };
  };
  /** Фигуры логотипа (GamePush и партнёр через разделитель) в рамке r: размеры, зазор разделителя, общая ширина и высота */
  const logoPieces = (r: { w: number; h: number }) => {
    const pieces = [ownLogo && fitLogo(ownLogo, r.w, r.h), ...partnerImages.map(img => fitLogo(img, r.h * 2.8, r.h * 0.9))].filter(Boolean) as { img: any; w: number; h: number }[];
    const gap = r.h * 0.45;
    const raw = pieces.reduce((n, p) => n + p.w, 0) + Math.max(0, pieces.length - 1) * gap * 2;
    if (partnerImages.length > 1 && raw > safe.w * 0.42) {
      const k = safe.w * 0.42 / raw;
      for (const p of pieces) { p.w *= k; p.h *= k; }
      return { pieces, gap: gap * k, total: raw * k, h: Math.max(...pieces.map(p => p.h)) };
    }
    return { pieces, gap, total: raw, h: Math.max(0, ...pieces.map((p) => p.h)) };
  };

  // Верх заглавных букв первой строки заголовка: общая для обоих режимов точка отсчёта лого
  const anchorEl = themedLogo ? (wideCut || lowerEvent ? elements : layout.elements).find((e): e is Extract<Element, { type: "stack" }> => e.type === "stack" && isAnchor(e)) : undefined;
  const anchorTop = anchorEl ? place(textBoxOf(anchorEl), safe).y : null;
  /** Рамка лого в режиме inline для угла c: угол безопасной зоны, верх лого на уровне верха заглавных заголовка */
  const inlineRectOf = (c: LogoPos): Rect => {
    const own = ownLogo ? fitLogo(ownLogo, 1e6, 1e6) : null;
    const bw = 0.113 * W;
    const lp = logoPieces({ w: bw, h: bw / (own ? own.w / own.h : 1.8) });
    return { x: c.endsWith("r") ? safe.x + safe.w - lp.total : safe.x, y: c[0] === "t" ? anchorTop ?? safe.y : safe.y + safe.h - lp.h, w: lp.total, h: lp.h };
  };
  const badgeTitle = themedLogo && !inlineMode ? elements.find((e): e is Extract<Element, { type: "stack" }> =>
    e.type === "stack" && !e.parent && e.items.some(i => i.field === "title")) : undefined;
  const badgeGP = ownLogo && (input.logos.onGreen ?? ownLogo);
  const bottomTitle = badgeTitle?.valign === "bottom";
  const following = badgeTitle && !bottomTitle ? elements.filter((e): e is Extract<Element, { type: "stack" }> =>
    e.type === "stack" && !e.parent && e.box.y > badgeTitle.box.y && e.box.x < badgeTitle.box.x + badgeTitle.box.w &&
    e.box.x + e.box.w > badgeTitle.box.x) : [];
  const fixedList = following.find(e => e.items.length > 1 && e.items.every(i => i.size?.min === i.size?.max));
  let badges: ReturnType<typeof logoBadges> = null;
  const above = data.badgePosition === "above";
  const row = data.badgeLayout === "row";
  // Для верхнего заголовка резервируем полосу до расчёта всех текстовых блоков.
  if (above && badgeTitle && theme && !bottomTitle) {
    badges = logoBadges(env, input.brand, theme, S, badgeGP, partnerImages,
      { ...safe, h: safe.h * 0.27 }, badgeCorner?.endsWith("r") ? "right" : "left", safe.w, row);
  }
  const band = badges ? badges.rect.h + logoGap : 0;
  const content = { ...safe, y: safe.y + band, h: safe.h - band };
  const lowBadges = !above && badgeCorner?.startsWith("b") && !bottomTitle;
  const slotRect = themedLogo && !badgeTitle ? inlineRectOf(corner) : null;

  // Прямоугольник и фактический вертикальный размер блока текста с учётом лого (сужение по ширине, если они пересекаются)
  const topBlocks = elements.filter((e): e is Extract<Element, {type:"stack"}> =>
    e.type === "stack" && !e.parent && e.valign === "top");
  const heading = flowDates && topBlocks.find(e => e.items.some(i => i.field === "title"));
  const dateBlock = heading && topBlocks.find(e => e !== heading && e.items.some(i => i.field === "date" || i.field === "value"));
  const extentCache = new Map<object, { r: Rect; top: number; total: number; tail: number; avoid: Rect | null }>();
  const stackExtent = (e: Extract<Element, { type: "stack" }>) => {
    const hit = extentCache.get(e);
    if (hit) return hit;
    let r = place(textBoxOf(e), band && !e.parent ? content : baseFor(e.parent));
    if (e === dateBlock && heading) {
      const title = stackExtent(heading);
      if (title.total) {
        const gap = compactDates ? logoGap / 2 : logoGap;
        const bottom = title.top + title.total - title.tail;
        const afterBadges = badges && !above && !lowBadges ? badges.rect.y + badges.rect.h : bottom;
        const y = Math.max(bottom, afterBadges) + gap;
        const end = r.y + r.h;
        if (y < end) r = { ...r, y, h: end - y };
        if (model?.front && model.place && model.assetId) {
          const object = placedRect(W, H, model.place, 1, 1);
          const room = object.y - Math.max(bottom, afterBadges) - 1.5 * logoGap;
          const available = compactDates ? Math.max(room * 0.8, 0.09 * W) : room;
          if (room > 0 && object.x < r.x + r.w && object.x + object.w > r.x && available < r.h) {
            const fit = {...r, h: available};
            if (probeStack(e, fit, null).total <= available) r = fit;
            else if (compactDates && room < r.h && probeStack(e, {...r, h: room}, null).total <= room) r.h = room;
          }
        }
      }
    }
    const singleLine = e.items.length === 1 && e.items[0].maxLines === 1;
    if (band && (e === fixedList || (!e.parent && singleLine))) {
      const h = place(textBoxOf(e), safe).h;
      r = { ...r, y: Math.min(r.y, content.y + content.h - h), h };
    }
    if (!band && badges && e !== badgeTitle && !e.parent && badgeTitle) {
      const b = badges.rect;
      const title = extentCache.get(badgeTitle)!;
      if (following.includes(e) && r.y < b.y + b.h + logoGap && r.y + r.h > b.y - logoGap &&
          r.x < b.x + b.w + logoGap && r.x + r.w > b.x - logoGap) {
        const left = b.x + b.w / 2 < r.x + r.w / 2;
        const x = left ? b.x + b.w + logoGap : r.x;
        const end = left ? r.x + r.w : b.x - logoGap;
        if (lowBadges && (singleLine || (e === fixedList && layoutClassOf(format) !== "wide"))) {
          r = { ...r, y: b.y - logoGap - r.h };
        } else {
          r = { ...r, x, w: Math.max(10, end - x) };
        }
      } else if (fixedList && lowBadges && following.includes(e) && e !== fixedList) {
        const list = stackExtent(fixedList).r;
        r = { ...r, h: Math.max(10, Math.min(r.h, list.y - logoGap - r.y)) };
      } else if (bottomTitle && r.y < title.top && r.y + r.h > (above ? b.y : title.top) - logoGap) {
        r = { ...r, y: (above ? b.y : title.top) - logoGap - r.h };
      }
    }
    const lr = slotRect;
    const v = 4 * S;
    const slot = lr && !e.parent ? { x: lr.x - logoGap, y: lr.y - v, w: lr.w + logoGap * 2, h: lr.h + v * 2 } : null;
    // Блок с valign top: рядом с лого укорачиваются только пересекающиеся с ним строки
    let avoid: Rect | null = slot && e.valign === "top" ? slot : null;
    let m = probeStack(e, r, avoid);
    if (slot && !avoid && m.total > 0) {
      // Остальные блоки (внизу, по центру): сужаются целиком, если пересекаются с лого
      const hitsV = m.glyphTop < slot.y + slot.h && m.top + m.total > slot.y;
      const hitsH = r.x < slot.x + slot.w && r.x + r.w > slot.x;
      if (hitsV && hitsH) {
        const logoRight = slot.x + slot.w / 2 > r.x + r.w / 2;
        r = logoRight ? { ...r, w: Math.max(10, slot.x - r.x) } : { ...r, x: slot.x + slot.w, w: Math.max(10, r.x + r.w - (slot.x + slot.w)) };
        m = probeStack(e, r, null);
      }
    }
    const out = { r, top: m.top, total: m.total, tail: m.tail, avoid };
    extentCache.set(e, out);
    return out;
  };

  if (badgeTitle && theme && !band) {
    const title = stackExtent(badgeTitle);
    const align = badgeCorner ? (badgeCorner.endsWith("r") ? "right" : "left") : alignOf(badgeTitle);
    const column = badgeCorner ? safe : title.r;
    const end = safe.y + safe.h;
    const bottom = title.top + title.total - title.tail;
    const shared = following.map(e => place(e.box, safe)).filter(r =>
      align === "right" ? r.x + r.w >= column.x + column.w - logoGap : r.x <= column.x + logoGap);
    const maxWidth = shared.length ? Math.min(...shared.map(r => r.w * 0.32)) : column.w;
    const maxHeight = bottomTitle ? Math.min(safe.h * 0.3, title.top - safe.y - logoGap)
      : end - bottom - logoGap;
    badges = logoBadges(env, input.brand, theme, S, badgeGP, partnerImages,
      { ...column, h: Math.max(1, Math.min(safe.h * 0.4, maxHeight)) }, align, maxWidth, row);
    if (badges) {
      const b = badges.rect;
      const dy = bottomTitle && !above ? Math.min(0, end - b.h - logoGap - bottom) : 0;
      title.r = { ...title.r, y: title.r.y + dy };
      title.top += dy;
      b.y = above ? title.top - logoGap - b.h : lowBadges ? end - b.h : bottom + dy + logoGap;
    }
  }

  // Сторис (tall): объект и картинка заполняют всё свободное место под заголовком
  const isTall = layoutClassOf(format) === "tall";
  // Прямоугольник стека + фактический низ отрисованного текста (probe-замер, как у карточки fit=content)
  const stackRects: { r: Rect; bottom: number }[] = [];
  const centeredModel = elements.find(e => {
    if (e.type !== "object" || e.parent || e.photoField || e.storyFill === false || !template.solidBg ||
        fieldDef(e.field)?.category !== "3d" || (H > W && !vertical) || rightDates) return false;
    const ref = assetRefOf(data, e.field);
    if (!ref?.assetId || ref.place) return false;
    return !elements.some(other => other !== e && other.type === "object" && !other.parent && assetRefOf(data, other.field)?.assetId);
  });
  const packSquare = centeredModel && W === H && data.dateLayout !== "template";
  if ((vertical || packSquare) && !badges && elements.some(e => (e.type === "object" || e.type === "image") && !e.parent && e.storyFill !== false && !assetRefOf(data,e.field)?.place)) {
    const stacks = elements.filter((e): e is Extract<Element,{type:"stack"}> => e.type==="stack" && !e.parent && e.valign==="top")
      .sort((a,b)=>a.box.y-b.box.y);
    let cursor = safe.y;
    for (const e of stacks) {
      const t = stackExtent(e);
      if (!t.total) continue;
      if (e !== dateBlock && e.box.y > 0 && t.r.y > cursor) {
        const shift = cursor - t.r.y;
        t.r = {...t.r,y:cursor};
        t.top += shift;
      }
      cursor = Math.max(cursor,t.top+t.total+logoGap);
    }
  }
  if (isTall || vertical) {
    for (const e of elements) {
      if (e.type !== "stack" || ("parent" in e && e.parent)) continue;
      const x = stackExtent(e);
      stackRects.push({ r: x.r, bottom: badges && !above && !lowBadges && e === badgeTitle ? badges.rect.y + badges.rect.h : x.total > 0 ? Math.max(x.r.y, x.top + x.total) : x.r.y + x.r.h });
    }
  }
  const visualRect = (r: Rect, story = false) => {
    if (badges && badgeTitle) {
      const b = badges.rect;
      const title = stackExtent(badgeTitle);
      if (!story && r.h >= H * 0.98) return r;
      if (band && !story) {
        const scale = content.h / safe.h;
        return { ...r, y: content.y + (r.y - safe.y) * scale, h: r.h * scale };
      }
      if (bottomTitle) {
        const end = (above ? b.y : title.top) - logoGap;
        return { ...r, h: Math.max(10, Math.min(r.h, end - r.y)) };
      }
      if (r.x >= b.x + b.w + logoGap || r.x + r.w <= b.x - logoGap || r.y >= b.y + b.h + logoGap || r.y + r.h <= b.y - logoGap) return r;
      const start = lowBadges ? r.y : b.y + b.h + logoGap;
      const end = lowBadges ? b.y - logoGap : r.y + r.h;
      const right = b.x + b.w / 2 > safe.x + safe.w / 2;
      const x = right ? r.x : b.x + b.w + logoGap;
      const w = (right ? b.x - logoGap : r.x + r.w) - x;
      if (w > 0 && (w / r.w > (end - start) / r.h || (w > r.w * 0.5 && layoutClassOf(format) === "wide"))) {
        return { ...r, x, w };
      }
      const startY = lowBadges && end - start < r.h * 0.35
        ? Math.max(title.top + title.total + logoGap, end - r.h * 0.6) : start;
      return { ...r, y: startY, h: Math.max(10, end - startY) };
    }
    if (!slotRect || !anchorEl || corner !== "br" || layoutClassOf(format) !== "wide") return r;
    const title = place(textBoxOf(anchorEl), safe);
    if (r.y < title.y + title.h || r.y + r.h <= slotRect.y - logoGap) return r;
    const x = Math.max(safe.x, Math.min(r.x, slotRect.x - logoGap - r.w));
    return { ...r, x, w: Math.min(r.w, Math.max(1, slotRect.x - logoGap - x)) };
  };
  // В сторис при нижнем декоре оставляем место у края, иначе крупная модель полностью закрывает линии.
  const lowerSlot = (slot?: DecorSlot) => slot && slotPoint(slot).y === 1;
  const bottomDecor = (vertical || isTall) && (
    (data.extras ?? []).some(ex => lowerSlot(ex.slot) && input.assets[ex.assetId]?.category === "abstract") ||
    (template.solidBg && !template.noDecor && data.decorOn !== false && (input.decor ?? []).some(it =>
      it.enabled !== false && data.decor?.[it.id]?.on !== false && lowerSlot(data.decor?.[it.id]?.slot ?? it.slot))) ||
    placedObjects.some(({ ref }) => ref.place?.mode === "slot" && lowerSlot(ref.place.slot) && ref.assetId && input.assets[ref.assetId]?.category === "abstract")
  );
  const autoFit = (el: Extract<Element, {type:"object"|"image"}>, ref: AssetRef | null | undefined) => {
    const centered = el === centeredModel;
    if ((!vertical && !centered) || el.parent || el.storyFill === false || el.box.h >= 0.98 || ref?.place) return null;
    const original = place(el.box, el.abs ? full : safe);
    let top = safe.y, end = safe.y + safe.h;
    const gap = Math.max(logoGap, Math.min(W, H) * 0.04);
    const beside = centered && W > H && el.box.y < 0.4;
    let left = safe.x, right = safe.x + safe.w;
    let hasText = false;
    for (const e of elements) {
      if (e.type !== "stack" || e.parent) continue;
      const t = stackExtent(e);
      if (!t.total) continue;
      hasText = true;
      if (beside) {
        if (t.r.x + t.r.w / 2 < original.x + original.w / 2) left = Math.max(left, t.r.x + t.r.w + gap);
        else right = Math.min(right, t.r.x - gap);
      } else if (e.valign === "bottom" || (!centered && t.r.y > original.y + original.h * 0.7))
        end = Math.min(end, t.top - gap);
      else top = Math.max(top, t.top + t.total + gap);
    }
    if (!hasText || right - left < gap) return null;
    if (centered && el.type === "object" && el.box.y >= 0.4 && (W > H || (W === H && el.anchor === "center"))) top = Math.max(top, original.y);
    const logo = badges?.rect ?? slotRect;
    if (logo && logo.x < right + gap && logo.x + logo.w > left - gap) {
      if (lowBadges || (slotRect && corner.startsWith("b")) || bottomTitle) end = Math.min(end, logo.y - gap);
      else top = Math.max(top, logo.y + logo.h + gap);
    }
    if (bottomDecor) end = Math.min(end, H - W * 0.24);
    if (end - top < gap) return null;
    return { x: left, y: top, w: right - left, h: end - top };
  };
  const storyFillRect = (r: Rect, anchor: "center" | "bottom" | "bottom-right" | undefined): Rect => {
    // Верх — фактический нижний край текста самого низкого блока выше объекта (+ зазор), низ — край холста
    let bound = safe.y;
    for (const s of stackRects) if (s.r.y < r.y) bound = Math.max(bound, s.bottom);
    const y = bound + (badges ? logoGap : 0.02 * H);
    // По ширине разрешён вылет за край холста до 25% W с каждой стороны (объект масштабируется по высоте)
    const ov = bottomDecor ? 0 : 0.25 * W;
    let x0 = r.x - ov;
    let x1 = r.x + r.w + ov;
    if (anchor === "bottom-right") x1 = r.x + r.w;
    // Боковой текст не перекрываем: расширение не заходит под стек, стоящий строго сбоку от исходного бокса
    for (const s of stackRects) {
      if (s.r.y < H && s.bottom > y) {
        if (s.r.x + s.r.w <= r.x) x0 = Math.max(x0, s.r.x + s.r.w + 0.02 * W);
        else if (s.r.x >= r.x + r.w) x1 = Math.min(x1, s.r.x - 0.02 * W);
      }
    }
    if (bottomDecor) {
      x0 = Math.max(x0, safe.x);
      x1 = Math.min(x1, safe.x + safe.w);
    }
    const end = bottomDecor ? H - Math.min(safeIn.bottom, W * 0.24) : H;
    return { x: x0, y, w: Math.max(10, x1 - x0), h: Math.max(10, end - y) };
  };

  for (const el of elements) {
    env.layerStart?.(el.type);
    switch (el.type) {
      case "card": {
        let r = place(el.box, safe);
        let base: Rect | null = null;
        if (el.fit === "content") {
          // Карточка ровно по высоте текста: измеряем стек внутри неё и укорачиваем карточку
          const sEl = layout.elements.find((e) => e.type === "stack" && e.parent === "card");
          if (sEl && sEl.type === "stack") {
            const inner = inset(r, pad);
            const sb = place(sEl.box, inner);
            const align0 = (template.alignOptions?.includes(data.align as Align) ? data.align : null) ?? sEl.align ?? template.defaultAlign ?? "left";
            const probe = { total: 0 };
            drawStack(ctx, env, brand, template.fields, data, lang, input, sb, sEl.items, sEl.gap * W, "top", align0, W, tracking, format.minFont ?? null, [], S, false, probe);
            if (probe.total > 0) {
              const want = Math.min(r.h, sb.y - r.y + probe.total + pad + 1);
              const anchor = el.anchor ?? "top";
              const dy = anchor === "top" ? 0 : anchor === "bottom" ? r.h - want : (r.h - want) / 2;
              base = { x: r.x, y: r.y + dy, w: r.w, h: r.h };
              r = { x: r.x, y: r.y + dy, w: r.w, h: want };
            }
          }
        }
        const radius = brand.radius[el.radius] * S;
        if (data.glassOn !== false) {
          drawGlass(ctx, env, brand, canvasW, canvasH, r, radius, S, px, data.glass ?? el.glass, data.glassTone ?? "clear", grainOn, data.glassStyle ?? "classic", ms?.shift ?? 0);
          if (ms?.sheen != null) drawSheenSweep(ctx, r, radius, brand.radius.smoothing, ms.sheen, data.glassTone === "light" ? 1.2 : 1);
        }
        card = r;
        cardBase = base;
        break;
      }

      case "object": {
        const def = fieldDef(el.field);
        const ref = assetRefOf(data, el.field);
        if (ref?.place) break; // place-режим: объект рисуется слоем картинок поста
        const r0 = el.abs || (badges && !el.parent) ? visualRect(place(el.box, el.abs ? full : safe)) : place(el.box, baseFor(el.parent));
        // Парение: покачивание вверх-вниз; в сторис объект заполняет свободное место под заголовком
        let r = ms?.float != null ? { ...r0, y: r0.y + ms.float * r0.h * 0.035 } : r0;
        const fitted = autoFit(el, ref);
        if (fitted) r = ms?.float ? { ...fitted, y: fitted.y + ms.float * fitted.h * 0.025 } : fitted;
        else if (isTall && !(badges && bottomTitle) && el.storyFill !== false && !el.parent) r = lowBadges ? visualRect(storyFillRect(r0, el.anchor), true) : storyFillRect(r, el.anchor);
        let img = ref?.assetId ? input.images[ref.assetId] : undefined;
        if (img && ref?.color) img = tinted(env, img, DECOR_COLORS[ref.color]);
        const pDef = el.photoField ? fieldDef(el.photoField) : undefined;
        const pRef = el.photoField ? assetRefOf(data, el.photoField) : null;
        const pImg = pRef?.assetId ? input.images[pRef.assetId] : undefined;
        const frame = el.photoField && ref && eventFrame(input,env,img,ref,W,H);
        if (frame) r = frame.rect;
        const draw = (c: Ctx) => {
          c.save();
          const inner = objFx(c, r, ref ?? {});
          if (frame && frame.flipY) {
            c.translate(0, 2*inner.y+inner.h);
            c.scale(1,-1);
          }
          drawObject(c, env, img, inner, {
            flipY: !!frame && frame.flipY,
            scale: frame ? 1 : ref?.scale || 1,
            dx: frame ? 0 : ref?.dx || 0,
            dy: frame ? 0 : ref?.dy || 0,
            anchor: fitted ? "center" : el.anchor ?? "center",
            S,
            brand,
            label: def?.label ?? "Объект",
            placeholders: input.placeholders,
            photo: el.photoField ? { img: pImg, ref: pRef, label: pDef?.label ?? "Фото" } : undefined,
          });
          c.restore();
        };
        if (img || el.photoField) {
          if (ms?.pixel != null) drawPixelated(ctx, env, inflate(r, r.h * 0.05), ms.pixel, px, draw);
          else draw(ctx);
        } else if (input.placeholders) placeholder(ctx, r, def?.label ?? "Объект", S, brand);
        break;
      }

      case "photo": {
        const box = place(el.box, baseFor(el.parent));
        const d = Math.min(box.w, box.h);
        const r: Rect = { x: box.x + (box.w - d) / 2, y: box.y + (box.h - d) / 2, w: d, h: d };
        const ref = assetRefOf(data, el.field);
        const img = ref?.assetId ? input.images[ref.assetId] : undefined;
        if (img) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(r.x + d / 2, r.y + d / 2, d / 2, 0, Math.PI * 2);
          ctx.clip();
          ctx.fillStyle = brand.colors.surface2;
          ctx.fillRect(r.x, r.y, d, d);
          drawCover(ctx, img, r, ref!.scale || 1, ref!.dx || 0, ref!.dy || 0);
          ctx.restore();
        } else if (input.placeholders) {
          ctx.save();
          ctx.fillStyle = colorWithAlpha(brand.colors.surface2, 0.8);
          ctx.beginPath();
          ctx.arc(r.x + d / 2, r.y + d / 2, d / 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          placeholder(ctx, r, fieldDef(el.field)?.label ?? "Фото", S, brand, true);
        }
        if (el.ring !== false && img) {
          ctx.save();
          const pl = ms?.pulse ?? 0;
          ctx.lineWidth = 3 * S * (1 + 0.9 * pl);
          ctx.strokeStyle = resolveColor(brand, "accent", data.accent);
          if (pl > 0) {
            ctx.shadowColor = resolveColor(brand, "accent", data.accent);
            ctx.shadowBlur = 26 * S * pl * px;
          }
          ctx.beginPath();
          ctx.arc(r.x + d / 2, r.y + d / 2, d / 2 + ctx.lineWidth, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        break;
      }

      case "logo": {
        if (template.profileLogo) {
          const image = (theme && input.logos[theme.logo]) || input.logos[el.item];
          const box = place(el.box, safe);
          const scale = data.profileScales?.[format.id] ?? 1;
          const mark = image && fitLogo(image, box.w * scale, box.h * scale);
          if (!mark) break;
          const x = (W - mark.w) / 2, y = (H - mark.h) / 2;
          const ornaments = logoDecorKeys(data).map(key => assetRefOf(data, key)!);
          const masked = (ref: AssetRef) => ref.logoMask === "inside" || ref.logoMask === "cutout";
          const drawTrim = (target: Ctx, ref: AssetRef) => {
            const id = ref.assetId!;
            const trim = input.images[id];
            if (!trim) return;
            const size = fitLogo(trim, mark.w * 0.39, mark.h * 0.33);
            if (!size) return;
            const w = size.w * ref.scale, h = size.h * ref.scale;
            const left = x + mark.w * (0.27 + ref.dx) - w / 2;
            const top = y + mark.h * (0.02 + ref.dy) - h / 2;
            const art = theme?.id === "light" && id === "hnw-decor-7" ? tinted(env, trim, "#899b8c") : trim;
            target.save();
            target.globalAlpha *= ref.opacity ?? 1;
            if (masked(ref)) target.globalCompositeOperation = ref.logoMask === "inside" ? "source-atop" : "destination-out";
            target.drawImage(art, left, top, w, h);
            target.restore();
          };
          for (const ref of ornaments) if (ref.logoMask === "behind") drawTrim(ctx, ref);
          if (ornaments.some(masked)) {
            const layer = env.createCanvas(Math.ceil(mark.w * px), Math.ceil(mark.h * px));
            const c = layer.getContext("2d");
            c.scale(layer.width / mark.w, layer.height / mark.h);
            c.translate(-x, -y);
            c.drawImage(image, x, y, mark.w, mark.h);
            for (const ref of ornaments) if (masked(ref)) drawTrim(c, ref);
            ctx.drawImage(layer, x, y, mark.w, mark.h);
          } else {
            ctx.drawImage(image, x, y, mark.w, mark.h);
          }
          for (const ref of ornaments) if (!masked(ref) && ref.logoMask !== "behind") drawTrim(ctx, ref);
          break;
        }
        if (badges && el === logoEl) { badges.draw(ctx); break; }
        const r0 = place(el.box, baseFor(el.parent));
        // Угол логотипа: у плоских шаблонов рамку считает раскладка выше (режим inline/hang), иначе размер из раскладки
        let r: Rect;
        let lAlign: "left" | "right" | "center" | undefined;
        if (slotRect && el === logoEl) {
          r = slotRect;
          lAlign = corner.endsWith("l") ? "left" : "right";
        } else {
          r = corner === "tl" ? r0 : { x: corner.endsWith("l") ? safe.x : safe.x + safe.w - r0.w, y: corner[0] === "t" ? safe.y : safe.y + safe.h - r0.h, w: r0.w, h: r0.h };
          lAlign = corner === "tl" ? el.align : corner.endsWith("l") ? "left" : "right";
        }
        // Логотип GamePush и, если выбран, логотип партнёра через тонкий разделитель
        const { pieces, gap, total } = logoPieces(r);
        if (!pieces.length) break;
        let x = lAlign === "right" ? r.x + r.w - total : lAlign === "center" ? r.x + (r.w - total) / 2 : r.x;
        pieces.forEach((p, i) => {
          if (i > 0) {
            ctx.save();
            ctx.fillStyle = colorWithAlpha(brand.colors.text, 0.45);
            ctx.fillRect(x + gap - Math.max(1, 1.5 * S) / 2, r.y + r.h * 0.15, Math.max(1, 1.5 * S), r.h * 0.7);
            ctx.restore();
            x += gap * 2;
          }
          const lx = x;
          const ly = r.y + (r.h - p.h) / 2;
          if (ms?.pixel != null) drawPixelated(ctx, env, { x: lx, y: ly, w: p.w, h: p.h }, ms.pixel, px, (c) => c.drawImage(p.img, lx, ly, p.w, p.h));
          else ctx.drawImage(p.img, lx, ly, p.w, p.h);
          x += p.w;
        });
        break;
      }

      case "rect": {
        const r = place(el.box, el.abs ? full : baseFor(el.parent));
        ctx.save();
        ctx.fillStyle = colorWithAlpha(resolveColor(brand, el.color, data.accent), el.alpha ?? 1);
        cardPath(ctx, r, Math.min(radiusOf(brand, el.radius, "s", S), r.h / 2, r.w / 2));
        ctx.fill();
        ctx.restore();
        break;
      }

      case "image": {
        let r = el.abs || (badges && !el.parent) ? visualRect(place(el.box, el.abs ? full : safe)) : place(el.box, baseFor(el.parent));
        const ref = assetRefOf(data, el.field);
        const img = ref?.assetId ? input.images[ref.assetId] : undefined;
        const fitted = autoFit(el,ref);
        // Сторис: картинка заполняет безопасную зону по ширине и тянется вверх до заголовка
        if (fitted) {
          r = fitted;
          if (el.frameField && img?.width && img?.height) {
            const k = Math.min(r.w/img.width, r.h/img.height);
            const w = img.width*k, h = img.height*k;
            r = {x:r.x+(r.w-w)/2, y:r.y+(r.h-h)/2, w, h};
          }
        } else if (isTall && !(badges && bottomTitle) && el.storyFill !== false && !el.parent) {
          let bound = safe.y;
          for (const s of stackRects) if (s.r.y < r.y) bound = Math.max(bound, s.bottom);
          const y = bound + (badges ? logoGap : 0.02 * H);
          r = { x: safe.x, y, w: safe.w, h: Math.max(10, r.y + r.h - y) };
          if (lowBadges) r = visualRect(r, true);
        }
        const radius = radiusOf(brand, el.radius, "l", S);
        if (img) {
          const draw = (c: Ctx) => {
            c.save();
            cardPath(c, r, radius);
            c.clip();
            c.fillStyle = brand.colors.surface2;
            c.fillRect(r.x, r.y, r.w, r.h);
            drawCover(c, img, r, ref!.scale || 1, ref!.dx || 0, ref!.dy || 0);
            if (el.fadeBottom) {
              const g = c.createLinearGradient(0, r.y + r.h, 0, r.y + r.h * (1 - el.fadeBottom));
              g.addColorStop(0, brand.colors.bg);
              g.addColorStop(1, colorWithAlpha(brand.colors.bg, 0));
              c.fillStyle = g;
              c.fillRect(r.x, r.y + r.h * (1 - el.fadeBottom) - 1, r.w, r.h * el.fadeBottom + 1);
            }
            if (el.fadeTop) {
              const g = c.createLinearGradient(0, r.y, 0, r.y + r.h * el.fadeTop);
              g.addColorStop(0, brand.colors.bg);
              g.addColorStop(1, colorWithAlpha(brand.colors.bg, 0));
              c.fillStyle = g;
              c.fillRect(r.x, r.y, r.w, r.h * el.fadeTop + 1);
            }
            c.restore();
            if (el.radius === "none") return;
            // Тонкая светлая обводка, чтобы картинка не сливалась с фоном
            c.save();
            cardPath(c, r, radius);
            c.lineWidth = Math.max(1, 1.5 * S);
            c.strokeStyle = colorWithAlpha("#FFFFFF", 0.18);
            c.stroke();
            c.restore();
          };
          if (ms?.pixel != null) drawPixelated(ctx, env, inflate(r, r.h * 0.02), ms.pixel, px, draw);
          else draw(ctx);
        } else if (input.placeholders) placeholder(ctx, r, fieldDef(el.field)?.label ?? "Картинка", S, brand);
        break;
      }

      case "badge": {
        const def = fieldDef(el.field);
        const value = data.fields[el.field];
        const opt = def?.options?.find((o) => o.id === value);
        if (!opt) break;
        const base = baseFor(el.parent);
        const r = place(el.box, base);
        const size = el.size * W;
        const color = brand.colors.product[opt.id] ?? accentColor(brand, data.accent);
        const label = prepare(brand, opt.label[lang], lang);
        const family = brand.fonts.text.family;
        ctx.save();
        ctx.font = `600 ${size}px "${family}", system-ui, sans-serif`;
        if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
        const tw = ctx.measureText(label).width;
        const padX = size * 0.75;
        const bh = size * 1.9;
        const bw = tw + padX * 2;
        const x = el.align === "center" ? r.x + (r.w - bw) / 2 : r.x;
        const pl = ms?.pulse ?? 0;
        if (pl > 0) {
          // Пульс: бейдж чуть вырастает и светится
          const bx = x + bw / 2;
          const by = r.y + bh / 2;
          ctx.translate(bx, by);
          ctx.scale(1 + 0.07 * pl, 1 + 0.07 * pl);
          ctx.translate(-bx, -by);
          ctx.shadowColor = color;
          ctx.shadowBlur = 22 * S * pl * px;
        }
        cardPath(ctx, { x, y: r.y, w: bw, h: bh }, bh / 2);
        ctx.fillStyle = colorWithAlpha(color, 0.16 + 0.14 * pl);
        ctx.fill();
        ctx.lineWidth = Math.max(1, 1.5 * S);
        ctx.strokeStyle = colorWithAlpha(color, 0.9);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "left";
        ctx.fillText(label, x + padX, r.y + bh / 2 + size * 0.34);
        ctx.restore();
        break;
      }

      case "stack": {
        const ext = el.parent ? null : stackExtent(el);
        const box = ext ? ext.r : place(el.box, baseFor(el.parent));
        const align = alignOf(el);
        // Светлое стекло: цвета по умолчанию («текст» и «приглушённый») меняем на тёмные
        const onLight = el.parent === "card" && !!card && data.glassOn !== false && data.glassTone === "light";
        const valign = el.parent === "card" && cardBase ? "top" : el.valign;
        drawStack(ctx, env, brand, template.fields, data, lang, input, box, el.items, el.gap * W, valign, align, W, tracking, format.minFont ?? null, issues, S, onLight, undefined, ms, isAnchor(el), ext?.avoid ?? null, invertPass);
        break;
      }
    }
  }

  // Инвертированные копии базового текста обрезаются маской и ложатся поверх обычных
  if (invertPass?.used && contrastMask) {
    const ic = invertPass.ctx;
    ic.save();
    ic.setTransform(1, 0, 0, 1, 0, 0);
    ic.globalCompositeOperation = "destination-in";
    ic.drawImage(contrastMask, 0, 0, canvasW, canvasH);
    ic.restore();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(invertPass.canvas, 0, 0);
    ctx.restore();
  }

  env.layerStart?.("front");
  drawLayerImages(ctx, env, input, W, H, true, layerObjects);
  return { issues };
}

function mirrorElement(el: Element): Element {
  if ("parent" in el && el.parent) return el;
  const box = { ...el.box, x: 1 - el.box.x - el.box.w };
  if (el.type === "logo") return { ...el, box, align: el.align === "right" ? "left" : el.align === "center" ? "center" : "right" };
  return { ...el, box };
}

/**
 * Дрейф фона: пять мягких пятен света плавают по кадру, меняют размер и чуть вытягиваются.
 * Траектории замкнуты по фазе 0..1, поэтому ролик зацикливается без скачка.
 */
function drawFloatingBlobs(ctx: Ctx, W: number, H: number, ph: number, strength: number, accent: string) {
  const TAU = Math.PI * 2;
  const big = Math.max(W, H);
  // Светлый оттенок акцента в HEX: colorWithAlpha понимает только HEX, rgb() отдал бы непрозрачный цвет
  const light = isHex(accent)
    ? "#" + [16, 8, 0].map((sh) => { const v = (parseInt(accent.slice(1), 16) >> sh) & 255; return Math.round(v + (255 - v) * 0.55).toString(16).padStart(2, "0"); }).join("")
    : "#ffffff";
  // x, y: сколько раз за ролик пятно обходит свою траекторию; r: сколько раз «дышит» размером
  const blobs = [
    { c: accent, a: 0.34, r: 0.36, mx: 1, my: 2, mr: 1, p: [0, 1.3, 0.4], op: "screen", sy: 0.8 },
    { c: light, a: 0.2, r: 0.26, mx: 2, my: 1, mr: 2, p: [2.2, 0.5, 2.0], op: "screen", sy: 1.2 },
    { c: accent, a: 0.26, r: 0.3, mx: 1, my: 1, mr: 1, p: [4.1, 2.9, 3.3], op: "screen", sy: 0.7 },
    { c: "#ffffff", a: 0.1, r: 0.2, mx: 2, my: 2, mr: 3, p: [5.3, 3.6, 1.1], op: "screen", sy: 1 },
    { c: "#000000", a: 0.34, r: 0.4, mx: 1, my: 2, mr: 2, p: [1.1, 4.4, 5.0], op: "source-over", sy: 0.85 },
  ];
  ctx.save();
  for (const b of blobs) {
    const cx = W * (0.5 + 0.34 * Math.sin(TAU * b.mx * ph + b.p[0]));
    const cy = H * (0.5 + 0.34 * Math.sin(TAU * b.my * ph + b.p[1]));
    // Размер колеблется от 60% до 140%, форма слегка растягивается в такт
    const breath = Math.sin(TAU * b.mr * ph + b.p[2]);
    const r = big * b.r * (1 + 0.4 * breath);
    const stretch = b.sy * (1 + 0.18 * Math.sin(TAU * b.mr * ph + b.p[2] + 1.5));
    const a = Math.min(1, b.a * strength);
    ctx.save();
    ctx.globalCompositeOperation = b.op;
    ctx.translate(cx, cy);
    ctx.scale(1, stretch);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, colorWithAlpha(b.c, a));
    g.addColorStop(0.45, colorWithAlpha(b.c, a * 0.45));
    g.addColorStop(1, colorWithAlpha(b.c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }
  ctx.restore();
}

function placeholder(ctx: Ctx, r: Rect, label: string, S: number, brand: BrandTokens, round = false) {
  ctx.save();
  ctx.setLineDash([10 * S, 8 * S]);
  ctx.lineWidth = 2 * S;
  ctx.strokeStyle = colorWithAlpha(brand.colors.textMuted, 0.7);
  if (round) {
    ctx.beginPath();
    ctx.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 2 - ctx.lineWidth, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    cardPath(ctx, inset(r, ctx.lineWidth), 16 * S);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.fillStyle = colorWithAlpha(brand.colors.textMuted, 0.9);
  ctx.font = `500 ${Math.max(14, 22 * S)}px "${brand.fonts.text.family}", system-ui, sans-serif`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2);
  ctx.restore();
}

/** Широкий кадр: левые тексты идут одной колонкой сверху, чтобы кегль набирался крупно и без пустот между блоками */
function wideColumn(elements: Element[], shown: (field: string) => boolean, short: (field: string) => boolean, logo?: LogoPos): Element[] {
  const visuals = elements.filter((e): e is Extract<Element, { type: "object" | "image" }> => (e.type === "object" || e.type === "image") && !e.parent);
  const visible = visuals.filter((v) => shown(v.field));
  const left = elements
    .filter((e): e is Extract<Element, { type: "stack" }> => e.type === "stack" && !e.parent && e.box.x === 0)
    .sort((a, b) => a.box.y - b.box.y);
  const head = left.find((e) => e.items.some((i) => i.field === "title"));
  // Подборки со списком остаются в своей сетке: три блока и так занимают всю высоту
  if (!head || left.some((e) => e.items.some((i) => i.size.min === i.size.max))) return elements;
  const side = elements.some((e) => e.type === "stack" && !e.parent && e.box.x > 0);
  // Картинка в правой колонке ограничивает ширину, низкая картинка под заголовком ограничивает только высоту
  const beside = visible.filter((v) => v.box.y < 0.4);
  const below = visible.filter((v) => v.box.y >= 0.4);
  const w = beside.length || side ? Math.min(0.58, ...beside.map((v) => v.box.x - 0.02)) : below.length && left.length > 1 ? Math.min(...below.map((v) => v.box.x)) + 0.12 : 0.86;
  const h = below.length && left.length === 1 ? Math.max(head.box.h, Math.min(...below.map((v) => v.box.y)) - 0.02) : 1;
  const items = left.flatMap((e) => e.items);
  const full = logo?.startsWith("b") && !beside.length && !side ? 1 : 0;
  // Знак внизу занимает нижнюю полосу: колонка над ним короче
  const bottom = logo === "bl" || (logo === "br" && (full || w > 0.8)) ? 0.8 : 1;
  const title = items.find((i) => i.field === "title")!;
  const target = visible.length || side ? 0.078 : 0.1;
  const grow = Math.max(1, target / title.size.max);
  const merged: Element = {
    ...head,
    box: { x: 0, y: 0, w: full || Math.max(w, 0.46), h: Math.min(h, bottom) },
    noLogoBox: undefined,
    items: items.map((i, n) => ({
      ...i,
      // Даты и числа крупнее заголовка на одну ступень, короткий оффер на две
      size: i === title ? { min: i.size.min, max: i.size.max * grow }
        : { min: i.size.min, max: Math.min(i.size.max * grow, title.size.max * grow * (short(i.field) ? 1.78 : 1.333)) },
      gapAfter: n < items.length - 1 && i.field !== items[n + 1].field ? Math.max(i.gapAfter ?? 0, 0.022) : i.gapAfter,
    })),
  };
  return elements
    .filter((e) => !(e.type === "stack" && left.includes(e) && e !== head) && !((e.type === "object" || e.type === "image") && visuals.includes(e) && !shown(e.field)))
    .map((e) => (e === head ? merged : e));
}

function drawStack(
  ctx: Ctx,
  env: RenderEnv,
  brand: BrandTokens,
  fields: FieldDef[],
  data: PostData,
  lang: Lang,
  input: RenderInput,
  box: Rect,
  items: TextItem[],
  gap: number,
  valign: "top" | "middle" | "bottom",
  align: Align,
  W: number,
  tracking: number,
  minFont: number | null,
  issues: Issue[],
  S: number,
  onLight = false,
  measureOnly?: { total: number; capOffset?: number; tail?: number },
  ms?: MotionState | null,
  capAlign = false,
  avoid: Rect | null = null,
  inv: InvertPass | null = null,
) {
  // Список абзацев с их стилями
  const entries: Entry[] = [];
  const dates = supportsDates(input.template.id) && data.dates?.items.length ? data.dates : undefined;
  for (const item of items) {
    const def = fields.find((f) => f.id === item.field);
    if (!def) continue;
    const roleFont = brand.fonts[item.role];
    const weight = item.weight ?? (item.role === "display" ? roleFont.weights[roleFont.weights.length - 1] : roleFont.weights[0]);
    const own = data.colors?.[def.id];
    const color = textColor(brand, data, def.id, item.color, onLight);
    const base = {
      field: def.id,
      family: roleFont.family,
      weight,
      maxPx: item.size.max * W,
      minPx: item.size.min * W,
      color,
      inv: !!inv && !onLight && (!own || own === "auto" || isNeutral(color))
        && (color === brand.colors.text || color === brand.colors.textMuted || (isNeutral(color) && inv!.textIsLight === luminance(color) > 0.5)),
      maxLines: item.maxLines,
      lh: item.lineHeight ?? (item.role === "display" ? brand.type.lineHeight : 1.28),
    };
    if (dates && def.id === "unit") continue;
    if (dates && def.id === "value") {
      entries.push({...base, dates, text:"00", bullet:false, lh:1.26, maxPx:Math.min(base.maxPx, box.w / dateWidth(dates)), gapAfter:0, gapIsInner:false});
      continue;
    }
    if (def.type === "list") {
      const list = listOf(data, def, lang);
      list.forEach((t, i) =>
        entries.push({ ...base, text: splitHighlight(prepare(brand, t, lang)).plain, bullet: true, gapAfter: i === list.length - 1 ? (item.gapAfter ?? 0) * W : 0.3, gapIsInner: i !== list.length - 1 }),
      );
    } else {
      const t = textOf(data, def, lang);
      const sp = t ? splitHighlight(prepare(brand, t, lang)) : null;
      if (sp?.hl && data.highlightStyles?.[def.id] === "marker") base.lh = Math.max(1.12, base.lh);
      if (t && sp) entries.push({ ...base, text: sp.plain, hl: sp.hl, bullet: false, gapAfter: (item.gapAfter ?? 0) * W, gapIsInner: false });
    }
  }
  if (!entries.length) return;

  // Автоподгон: общий коэффициент уменьшает все абзацы вместе, пока всё не поместится
  const capOff = (e: Entry, size: number) => {
    setFont(ctx, e, size, tracking);
    const asc = ctx.measureText("H").actualBoundingBoxAscent;
    return (e.lh * size - size) / 2 + size * 0.8 - (asc > 0 ? asc : size * 0.71);
  };
  const measure = (f: number, column = true) => {
    const placed: Placed[] = [];
    let total = 0;
    let ok = true;
    // Верх блока для оценки, какие строки соседствуют с лого (только valign top): верх первой строки за вычетом выравнивания по заглавным
    const size0 = Math.max(6, entries[0].minPx, entries[0].maxPx * f);
    const top0 = box.y - (capAlign ? capOff(entries[0], size0) : 0);
    entries.forEach((e, i) => {
      // Каждый абзац сжимается не ниже своего минимума, сильнее всех сжимается самый крупный
      const size = Math.max(6, e.minPx, e.maxPx * f);
      setFont(ctx, e, size, tracking);
      const indent = e.bullet ? size * 0.95 : 0;
      const lineH = size * e.lh;
      // Строки, чья полоса пересекается с лого по вертикали, укорочены: слева или справа от лого
      const spanOf = (li: number) => {
        let x0 = box.x + indent;
        let x1 = box.x + box.w;
        if (avoid && valign === "top") {
          const yy = top0 + total + li * lineH;
          const a = yy + (lineH - size) / 2;
          const leftLogo = avoid.x + avoid.w / 2 <= box.x + box.w / 2;
          const keepColumn = column && capAlign && leftLogo && avoid.y <= box.y && avoid.w < box.w * 0.4;
          if (keepColumn || (a < avoid.y + avoid.h && a + size > avoid.y)) {
            if (avoid.x + avoid.w / 2 > box.x + box.w / 2) x1 = Math.min(x1, avoid.x);
            else x0 = Math.max(x0, avoid.x + avoid.w);
          }
        }
        return { x0, x1 };
      };
      const lines = wrap(ctx, e.text, (li) => {
        const sp = spanOf(li);
        return Math.max(1, sp.x1 - sp.x0);
      });
      const spans = lines.map((_, li) => spanOf(li));
      if (capAlign && avoid && avoid.y <= box.y && e.field === "title" && !e.text.includes("\n") && lines.length > 1 && lines.length <= 5 && e.text.length <= 180) {
        balanceTitle(ctx, lines, spans.map(sp => sp.x1 - sp.x0));
      }
      // Когда шрифт уже на минимуме, строка, укороченная лого, не должна ломать лимит строк
      const extra = size <= e.minPx + 0.01 && spans.some((sp) => sp.x1 - sp.x0 < box.w - indent - 0.5) ? 1 : 0;
      if (e.maxLines && lines.length > e.maxLines + extra) ok = false;
      lines.forEach((l, li) => {
        if ((e.dates ? dateWidth(e.dates) * size : ctx.measureText(l).width) > spans[li].x1 - spans[li].x0 + 0.5) ok = false;
      });
      let pos = 0;
      const starts = lines.map((l) => {
        const i = e.text.indexOf(l, pos);
        const st = i < 0 ? pos : i;
        pos = st + l.length;
        return st;
      });
      placed.push({ entry: e, size, lines, starts, spans });
      total += lines.length * lineH;
      if (i < entries.length - 1) total += e.gapIsInner ? e.gapAfter * size : gap * f + e.gapAfter * f;
    });
    if (total > box.h) ok = false;
    return { placed, total, ok };
  };

  const step = data.titleStep ?? 0;
  const title = step ? entries.find((e) => e.field === "title") : undefined;
  const fit = () => {
  let f = 1;
  let column = true;
  let result = measure(f);
  while (!result.ok && f > 0.05) {
    f *= 0.96;
    if (column && f < 0.7 && capAlign && avoid && avoid.x < box.x && avoid.y <= box.y) {
      column = false;
      f = 1;
    }
    result = measure(f, column);
  }
  if (result.ok && capAlign && avoid && avoid.y <= box.y && entries.length === 1 && entries[0].field === "title" && !entries[0].text.includes("\n")) {
    const score = (p: Placed) => {
      setFont(ctx, p.entry, p.size, tracking);
      const lengths = p.lines.map(l => ctx.measureText(l).width);
      return Math.min(...lengths) / Math.max(1, ...lengths);
    };
    const first = result.placed[0];
    const initial = score(first);
    if (initial < 0.6 && first.lines.length >= 2) {
      for (let k = 0.98; k >= 0.75; k -= 0.02) {
        if (f * k < 0.7) break;
        const candidate = measure(f * k, column);
        const p = candidate.placed[0];
        if (p.size === first.size) break;
        if (candidate.ok && score(p) >= Math.max(0.65, initial + 0.15)) {
          f *= k;
          result = candidate;
          break;
        }
      }
    }
  }
  return { f, result };
  };
  let { f, result } = fit();
  if (title) {
    // Кегль заголовка: соседняя ступень типошкалы бренда от подобранного; остальные абзацы не меняются
    const scale = brand.type.scale;
    const design = (title.maxPx / W) * 1080;
    const at = scale.reduce((best, v, i) => (Math.abs(v - design) < Math.abs(scale[best] - design) ? i : best), 0);
    const factor = (scale[Math.min(scale.length - 1, Math.max(0, at + step))] ?? scale[at]) / scale[at];
    for (const p of result.placed) Object.assign(p.entry, { maxPx: p.size, minPx: Math.min(p.entry.minPx, p.size) });
    const size = title.maxPx;
    const lines = title.maxLines;
    if (lines && step > 0) title.maxLines = lines + 1;
    const others = result.placed.map((p) => p.entry).filter((e) => e !== title).map((e) => ({ e, maxPx: e.maxPx, minPx: e.minPx }));
    // Крупнее: заголовку отдаётся место остальных абзацев, они уступают, но не больше чем вдвое
    // Сначала бережём остальные абзацы: берём самый крупный заголовок при наименьшей их уступке
    const grow = step > 0 ? [factor, 1.24, 1.15, 1.1].filter((k) => k <= factor) : [factor];
    let done = false;
    for (const g of step > 0 ? [1, 0.92, 0.84, 0.75, 0.66, 0.58, 0.5, 0.45] : [1]) {
      for (const k of grow) {
        title.maxPx = size * k;
        title.minPx = Math.min(title.minPx, title.maxPx);
        for (const o of others) Object.assign(o.e, { maxPx: o.maxPx * g, minPx: Math.min(o.minPx, o.maxPx * g) });
        f = 1;
        result = measure(f);
        done = result.ok || step < 0;
        if (done) break;
      }
      if (done) break;
    }
    if (!done) {
      for (const o of others) Object.assign(o.e, { maxPx: o.maxPx, minPx: o.minPx });
      title.maxPx = size;
      title.maxLines = lines;
      ({ f, result } = fit());
      issues.push({ code: "tooLong", severity: "warn", field: "title", message: "Крупнее заголовок здесь не помещается. Сократите текст." });
    }
  }
  const { placed, total } = result;
  // Выравнивание по верху заглавных: блок сдвигается вверх на расстояние от верха строки до верха заглавных первой строки
  let capOffset = 0;
  if (capAlign && valign === "top" && placed.length) {
    const p0 = placed[0];
    setFont(ctx, p0.entry, p0.size, tracking);
    const asc = ctx.measureText("H").actualBoundingBoxAscent;
    const lineH0 = p0.size * p0.entry.lh;
    capOffset = (lineH0 - p0.size) / 2 + p0.size * 0.8 - (asc > 0 ? asc : p0.size * 0.71);
  }
  if (measureOnly) {
    measureOnly.total = total;
    measureOnly.capOffset = capOffset;
    const last = placed[placed.length - 1];
    if (data.logoMode === "hang" && last?.lines.length && !last.entry.dates) {
      setFont(ctx, last.entry, last.size, tracking);
      const descent = ctx.measureText(last.lines[last.lines.length - 1]).actualBoundingBoxDescent;
      if (Number.isFinite(descent)) measureOnly.tail = last.size * (last.entry.lh / 2 - 0.3) - descent;
    }
    return;
  }
  if (!result.ok) {
    issues.push({ code: "overflow", severity: "error", message: "Текст не помещается в отведённое место даже в минимальном размере. Сократите текст." });
  }
  const squeezed = placed.find((p) => p.size < p.entry.maxPx * 0.7 - 0.5);
  if (squeezed && result.ok) {
    issues.push({ code: "tooLong", severity: "warn", field: squeezed.entry.field, message: "Текст длинный для этого формата: пришлось сильно уменьшить шрифт. Лучше сократить." });
  }
  if (minFont !== null) {
    const tiny = placed.find((p) => p.size < minFont - 0.5);
    if (tiny) issues.push({ code: "smallFont", severity: "warn", field: tiny.entry.field, message: `Кегль ${Math.round(tiny.size)} px меньше минимума формата (${minFont} px)` });
  }

  // Висячие предлоги: строка не должна заканчиваться коротким предлогом или союзом
  for (const p of placed) {
    for (let i = 0; i < p.lines.length - 1; i++) {
      const last = p.lines[i].split(/[ ]/).pop() ?? "";
      if (isHangingWord(last, lang)) {
        issues.push({ code: "hangingPreposition", severity: "warn", field: p.entry.field, message: `Висячий предлог «${last}» в конце строки` });
        break;
      }
    }
  }

  // Позиция блока
  const startY = (valign === "top" ? box.y : valign === "middle" ? box.y + (box.h - total) / 2 : box.y + box.h - total) - capOffset;

  // Проверка контраста по реальным пикселям под текстом; строки, которые покроет авто-контраст, не проверяем
  if (!ms) contrastCheck(ctx, env, input, box, startY, total, inv ? placed.filter((p) => !p.entry.inv) : placed, issues);

  // Анимация текста: построчное появление, пульс акцента, счётчик у первого числа
  const nLines = placed.reduce((a, p) => a + p.lines.length, 0);
  const counterEntry = ms?.counter != null ? placed.find((p) => !p.entry.bullet && !p.entry.dates && /\d/.test(p.entry.text))?.entry : undefined;
  const accentHex = resolveColor(brand, "accent", data.accent);
  const pulse = ms?.pulse ?? 0;
  let gi = 0;

  ctx.save();
  ctx.textBaseline = "alphabetic";
  let y = startY;
  placed.forEach((p, i) => {
    const { entry: e, size, lines, starts } = p;
    setFont(ctx, e, size, tracking);
    const ictx = inv && e.inv ? inv.ctx : null;
    if (ictx && inv) {
      setFont(ictx, e, size, tracking);
      ictx.fillStyle = inv.color;
      ictx.textAlign = e.bullet ? "left" : align;
    }
    // Текст в акцентном цвете на пульсе светлеет
    ctx.fillStyle = pulse > 0 && e.color === accentHex ? mixToWhite(e.color, 0.38 * pulse) : e.color;
    const lineH = size * e.lh;
    const indent = e.bullet ? size * 0.95 : 0;
    const textAlign = e.bullet ? "left" : align;
    ctx.textAlign = textAlign;
    lines.forEach((line, li) => {
      const sp = p.spans[li];
      const x = textAlign === "center" ? (sp.x0 + sp.x1) / 2 : textAlign === "right" ? sp.x1 : sp.x0;
      // Появление: каждая строка стартует чуть позже предыдущей
      let alpha = 1;
      let dy = 0;
      if (ms?.reveal != null) {
        const start = (gi / Math.max(1, nLines)) * 0.55;
        const k = Math.max(0, Math.min(1, (ms.reveal - start) / 0.45));
        const eased = 1 - Math.pow(1 - k, 3);
        alpha = eased;
        dy = (1 - eased) * size * 0.7;
      }
      gi++;
      if (alpha <= 0.002) {
        y += lineH;
        return;
      }
      const baseline = y + (lineH - size) / 2 + size * 0.8 + dy;
      ctx.globalAlpha = alpha;
      if (ictx) ictx.globalAlpha = alpha;
      if (e.bullet && li === 0) {
        const m = size * 0.3 * (1 + 0.55 * pulse);
        ctx.save();
        ctx.fillStyle = accentHex;
        ctx.fillRect(box.x + (size * 0.3 - m) / 2, baseline - size * 0.5 - m / 2 + size * 0.1 + dy * 0, m, m);
        ctx.restore();
      }
      if (e.dates) {
        const width = dateWidth(e.dates) * size;
        const left = textAlign === "center" ? x - width / 2 : textAlign === "right" ? x - width : x;
        drawDates(ctx, e.dates, lang, left, y + dy, size, textColor(brand, data, "unit", "text", onLight), brand.fonts.text.family);
        if (ictx && inv) {
          inv.used = true;
          drawDates(ictx, e.dates, lang, left, y + dy, size, inv.color, brand.fonts.text.family);
        }
      } else if (counterEntry === e && !(e.hl && data.highlightStyles?.[e.field] === "marker") && ms?.counter != null && li === lines.findIndex((l) => /\d/.test(l))) {
        // Положение считаем по итоговому тексту: строка и ячейки цифр стоят на месте, ничего не сдвигается
        const finalW = ctx.measureText(line).width;
        const startX = textAlign === "center" ? x - finalW / 2 : textAlign === "right" ? x - finalW : x;
        const flash = ms.counterFlash ?? 0;
        ctx.textAlign = "left";
        if (ms.counter < 1) {
          drawCountingLine(ctx, line, ms.counter, startX, baseline);
        } else if (flash > 0.001) {
          // Посадка: число вспыхивает белым, увеличивается и светится акцентом, затем возвращается
          const cx = startX + finalW / 2;
          const cy = baseline - size * 0.35;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(1 + 0.09 * flash, 1 + 0.09 * flash);
          ctx.translate(-cx, -cy);
          ctx.shadowColor = accentHex;
          ctx.shadowBlur = 44 * S * flash * (input.scale ?? 1);
          ctx.fillStyle = mixToWhite(e.color, 0.85 * flash);
          ctx.fillText(line, startX, baseline);
          ctx.restore();
        } else {
          ctx.textAlign = textAlign;
          ctx.fillText(line, x, baseline);
        }
        ctx.textAlign = textAlign;
      } else if (e.hl && !e.bullet && e.hl.slice(starts[li], starts[li] + line.length).some(Boolean)) {
        // Слова в *звёздочках* рисуются акцентным цветом, остальное цветом строки
        const runs: { t: string; on: boolean }[] = [];
        for (let k = 0; k < line.length; k++) {
          const on = !!e.hl[starts[li] + k];
          const last = runs[runs.length - 1];
          if (last && last.on === on) last.t += line[k];
          else runs.push({ t: line[k], on });
        }
        const total = ctx.measureText(line).width;
        let sx = textAlign === "center" ? x - total / 2 : textAlign === "right" ? x - total : x;
        const keep = ctx.fillStyle;
        ctx.textAlign = "left";
        if (ictx) ictx.textAlign = "left";
        for (const r of runs) {
          const marker = r.on && data.highlightStyles?.[e.field] === "marker";
          if (marker) paintMarker(ctx, sx, baseline, ctx.measureText(r.t).width, size, lineH, r === runs[0], r === runs[runs.length - 1]);
          ctx.fillStyle = marker ? "#111311" : r.on ? accentHex : keep;
          ctx.fillText(r.t, sx, baseline);
          if (ictx && !r.on && inv) {
            inv.used = true;
            ictx.fillText(r.t, sx, baseline);
          }
          sx += ctx.measureText(r.t).width;
        }
        ctx.fillStyle = keep;
        ctx.textAlign = textAlign;
        if (ictx) ictx.textAlign = textAlign;
      } else {
        ctx.fillText(line, x, baseline);
        if (ictx && inv) {
          inv.used = true;
          ictx.fillText(line, x, baseline);
        }
      }
      ctx.globalAlpha = 1;
      if (ictx) ictx.globalAlpha = 1;
      y += lineH;
    });
    if (i < placed.length - 1) y += e.gapIsInner ? e.gapAfter * size : gap * f + e.gapAfter * f;
  });
  ctx.restore();
  void S;
}

/**
 * Строка, пока число набегает: каждая цифра стоит в ячейке итогового числа (слева направо),
 * разряды, которых число ещё не достигло, не показываются. Шрифт и фон уже настроены снаружи.
 */
function drawCountingLine(ctx: Ctx, line: string, p: number, startX: number, baseline: number) {
  const parts = splitCount(line);
  if (!parts) {
    ctx.fillText(line, startX, baseline);
    return;
  }
  const cur = splitCount(countText(line, p))!.num;
  const hidden = parts.num.length - cur.length;
  const xAt = (i: number) => startX + ctx.measureText(parts.pre + parts.num.slice(0, i)).width;
  if (parts.pre) ctx.fillText(parts.pre, startX, baseline);
  for (let i = Math.max(0, hidden); i < parts.num.length; i++) {
    const ch = cur[i - hidden];
    if (/\s/.test(ch)) continue;
    const slotW = ctx.measureText(parts.num[i]).width;
    ctx.fillText(ch, xAt(i) + (slotW - ctx.measureText(ch).width) / 2, baseline);
  }
  if (parts.suf) ctx.fillText(parts.suf, xAt(parts.num.length), baseline);
}

const CONTRAST_MASK_CACHE = new WeakMap<object, Map<string, any>>();

/** Альфа-маска картинки-фона: где базовый текст сливается с ней (для белого текста светлые места, для тёмного — тёмные). */
function contrastMaskFor(
  env: RenderEnv,
  img: any,
  rect: Rect,
  crop: BackgroundCrop,
  drift: { dx: number; dy: number; kx: number; ky: number } | null,
  canvasW: number,
  canvasH: number,
  px: number,
  textIsLight: boolean,
): any | null {
  let map = CONTRAST_MASK_CACHE.get(img);
  const key = [canvasW, canvasH, px, crop.bgScale, crop.bgDx, crop.bgDy, drift ? [drift.dx, drift.dy, drift.kx, drift.ky].map((v) => v.toFixed(3)).join(",") : "", textIsLight ? 1 : 0].join("|");
  const hit = map?.get(key);
  if (hit !== undefined) return hit;
  const src = env.createCanvas(canvasW, canvasH);
  const sc = src.getContext("2d");
  sc.setTransform(px, 0, 0, px, 0, 0);
  if (drift) {
    sc.translate(rect.w / 2 + drift.dx * rect.w, rect.h / 2 + drift.dy * rect.h);
    sc.scale(drift.kx, drift.ky);
    sc.translate(-rect.w / 2, -rect.h / 2);
  }
  drawCoverFocus(sc, img, rect, crop.bgScale, crop.bgDx, crop.bgDy);
  const mask = lightMaskFromImage(env, src, canvasW, canvasH, textIsLight);
  if (!map) {
    map = new Map();
    CONTRAST_MASK_CACHE.set(img, map);
  }
  if (map.size > 12) map.clear();
  map.set(key, mask);
  return mask;
}

/** Альфа-маска «здесь базовый текст не читается»: плавный порог по яркости, умноженный на непрозрачность пикселя. */
export function lightMaskFromImage(env: RenderEnv, src: any, w: number, h: number, textIsLight: boolean): any | null {
  const k = Math.min(1, 1024 / Math.max(w, h));
  const mw = Math.max(1, Math.round(w * k));
  const mh = Math.max(1, Math.round(h * k));
  const small = env.createCanvas(mw, mh);
  const sc = small.getContext("2d");
  sc.drawImage(src, 0, 0, mw, mh);
  const d = sc.getImageData(0, 0, mw, mh).data;
  const out = sc.createImageData(mw, mh);
  const o = out.data;
  let any = false;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    if (a <= 0.03) continue;
    const lum = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    const need = Math.min(1, Math.max(0, ((textIsLight ? lum : 1 - lum) - 0.55) / 0.2)) * a;
    if (need <= 0) continue;
    any = true;
    o[i] = 255;
    o[i + 1] = 255;
    o[i + 2] = 255;
    o[i + 3] = Math.round(need * 255);
  }
  if (!any) return null;
  const mask = env.createCanvas(mw, mh);
  mask.getContext("2d").putImageData(out, 0, 0);
  return mask;
}

/** Берёт реальные пиксели под блоком текста и сравнивает с цветом шрифта. */
function contrastCheck(ctx: Ctx, env: RenderEnv, input: RenderInput, box: Rect, y: number, h: number, placed: Placed[], issues: Issue[]) {
  try {
    const px = input.scale ?? 1;
    const sw = Math.max(1, Math.round(box.w * px));
    const sh = Math.max(1, Math.round(h * px));
    const sx = Math.round(box.x * px);
    const sy = Math.round(y * px);
    const N = 24;
    const off = env.createCanvas(N, N);
    const ox = off.getContext("2d");
    ox.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, N, N);
    const data = ox.getImageData(0, 0, N, N).data;
    const lums: number[] = [];
    for (let i = 0; i < N * N; i++) {
      const hex = "#" + [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]].map((v) => v.toString(16).padStart(2, "0")).join("");
      lums.push(luminance(hex));
    }
    lums.sort((a, b) => a - b);
    const pct = (q: number) => lums[Math.min(lums.length - 1, Math.floor(q * lums.length))];
    const seen = new Set<string>();
    for (const p of placed) {
      if (seen.has(p.entry.color)) continue;
      seen.add(p.entry.color);
      const tl = luminance(p.entry.color);
      // Берём самый неудобный фон: для светлого текста самые светлые пиксели, и наоборот
      const bgL = tl > 0.4 ? pct(0.9) : pct(0.1);
      const ratio = (Math.max(tl, bgL) + 0.05) / (Math.min(tl, bgL) + 0.05);
      const need = p.size >= 24 ? 3 : 4.5;
      if (ratio < need) {
        issues.push({ code: "lowContrast", severity: "warn", field: p.entry.field, message: `Низкий контраст текста с фоном: ${ratio.toFixed(1)}:1, нужно от ${need}:1` });
      }
    }
  } catch {
    /* пиксели недоступны, пропускаем проверку */
  }
}

function inflate(r: Rect, d: number): Rect {
  return { x: r.x - d, y: r.y - d, w: r.w + d * 2, h: r.h + d * 2 };
}

function mixToWhite(color: string, t: number): string {
  if (!isHex(color)) return color;
  const n = parseInt(color.slice(1), 16);
  const m = (v: number) => Math.round(v + (255 - v) * t);
  return `rgb(${m((n >> 16) & 255)},${m((n >> 8) & 255)},${m(n & 255)})`;
}

/**
 * Пиксельное появление: рисуем объект во временный холст, сжимаем до сетки из крупных клеток и
 * растягиваем обратно без сглаживания. По мере роста prog клетки мельчают до исходной картинки.
 */
function drawPixelated(ctx: Ctx, env: RenderEnv, rect: Rect, prog: number, px: number, draw: (c: Ctx) => void): void {
  if (prog >= 0.999) {
    draw(ctx);
    return;
  }
  if (prog <= 0.001) return;
  const w = Math.max(1, Math.ceil(rect.w * px));
  const h = Math.max(1, Math.ceil(rect.h * px));
  const off = env.createCanvas(w, h);
  const o = off.getContext("2d");
  o.setTransform(px, 0, 0, px, -rect.x * px, -rect.y * px);
  draw(o);
  const longSide = Math.max(w, h);
  const cells = Math.max(4, Math.round(4 + (longSide - 4) * Math.pow(prog, 3)));
  const nw = Math.max(1, Math.round((w * cells) / longSide));
  const nh = Math.max(1, Math.round((h * cells) / longSide));
  const small = env.createCanvas(nw, nh);
  const sc = small.getContext("2d");
  sc.imageSmoothingEnabled = true;
  sc.imageSmoothingQuality = "high";
  sc.drawImage(off, 0, 0, nw, nh);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = Math.min(1, prog * 3);
  ctx.drawImage(small, rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}
