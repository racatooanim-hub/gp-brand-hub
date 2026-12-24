/**
 * Авто-контраст текста поверх картинки-фона: базовый текст инвертируется в местах,
 * где сливается с картинкой (белый на белом круге становится тёмным и наоборот).
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { lightMaskFromImage, renderPost } from "./engine";
import { defaultPostData } from "./post";
import type { Lang, PostData, RenderEnv, Template } from "./types";
import type { BrandTokens } from "../tokens";
import type { FormatItem } from "../library";

const ROOT = path.resolve(__dirname, "../../../..");
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")) as T;

const brand = readJson<BrandTokens>("brand/brand.json");
const formats = readJson<{ items: FormatItem[] }>("formats/formats.json").items;
const template = readJson<Template>("templates/new-feature.json");
const notice = readJson<Template>("templates/service-notice.json");
const format = formats.find((f) => f.id === "square")!;
const env: RenderEnv = { createCanvas: (w, h) => createCanvas(w, h) };
let images: Record<string, any> = {};

beforeAll(() => {
  for (const f of brand.fonts.display.files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts.display.family);
  // Левая часть тёмная, правая — белая: строки заголовка пересекают границу
  const half = createCanvas(1600, 1600);
  const h = half.getContext("2d");
  h.fillStyle = "#141A12";
  h.fillRect(0, 0, 1600, 1600);
  h.fillStyle = "#F4F4EE";
  h.fillRect(960, 0, 640, 1600);
  // Полностью тёмная картинка: маски нет, рендер прежний
  const dark = createCanvas(1600, 1600);
  dark.getContext("2d").fillStyle = "#141A12";
  dark.getContext("2d").fillRect(0, 0, 1600, 1600);
  images = { half, dark };
});

const TITLE = "Поддержка и модерация на каникулах без остановки *всегда*";

function post(over: Partial<PostData>): PostData {
  const d = defaultPostData(template);
  d.fields.title = { ru: TITLE, en: TITLE };
  d.composition = "top";
  d.backgroundAssetId = "half";
  d.grainOn = false;
  return { ...d, ...over };
}

function render(data: PostData, lang: Lang = "ru", tpl: Template = template) {
  const canvas = createCanvas(format.width!, format.height!);
  renderPost(canvas.getContext("2d"), env, { brand, template: tpl, format, lang, data, images, logos: {}, assets: {} });
  return canvas.getContext("2d").getImageData(0, 0, format.width!, format.height!).data;
}

/** Средняя яркость указанных пикселей (каждый step-й из списка индексов). */
function meanLum(d: Uint8ClampedArray, idx: number[], step = 7): number {
  let sum = 0, n = 0;
  for (let i = 0; i < idx.length; i += step) {
    const o = idx[i];
    sum += 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2];
    n++;
  }
  return n ? sum / n : 0;
}

describe("авто-контраст текста", () => {
  it("белый текст на белой области становится тёмным, на тёмной остаётся белым", () => {
    const off = render(post({ autoContrast: false }));
    const on = render(post({}));
    const splitX = (960 / 1600) * 1080; // граница картинки на холсте = 648
    // Слева фон тёмный: белые пиксели — только глифы, инверсии там нет
    const left: number[] = [];
    // Справа белый текст на белом не виден: инвертированные глифы ищем по разнице рендеров
    const right: number[] = [];
    for (let y = 0; y < 400; y++) {
      for (let x = 0; x < 1080; x++) {
        const o = (y * 1080 + x) * 4;
        if (x < splitX - 30 && off[o] > 225 && off[o + 1] > 225 && off[o + 2] > 225) left.push(o);
        if (x > splitX + 30 && Math.abs(on[o] - off[o]) > 80) right.push(o);
      }
    }
    expect(left.length).toBeGreaterThan(200);
    expect(right.length).toBeGreaterThan(200);
    // Слева текст остался белым, справа стал тёмным
    expect(meanLum(on, left)).toBeGreaterThan(200);
    expect(meanLum(on, right)).toBeLessThan(100);
    // Зелёный акцент (*всегда*) не инвертируется: ищем зелёные пиксели в белой зоне
    let accent = 0;
    for (let y = 0; y < 400; y++) {
      for (let x = 700; x < 1080; x++) {
        const o = (y * 1080 + x) * 4;
        if (on[o + 1] > 140 && on[o + 1] > on[o] * 1.6 && on[o + 1] > on[o + 2] * 1.6) accent++;
      }
    }
    expect(accent).toBeGreaterThan(50);
  });

  it("светлая тема: тёмный текст на тёмной области становится белым", () => {
    const on = render(post({ bgColor: "light" }));
    const off = render(post({ bgColor: "light", autoContrast: false }));
    const splitX = (960 / 1600) * 1080;
    // Слева тёмный текст на тёмном фоне невидим: инвертированные глифы ищем по разнице рендеров
    const left: number[] = [];
    // Справа фон белый: тёмные пиксели — только глифы, они должны остаться тёмными
    const right: number[] = [];
    for (let y = 0; y < 400; y++) {
      for (let x = 0; x < 1080; x++) {
        const o = (y * 1080 + x) * 4;
        if (x < splitX - 30 && Math.abs(on[o] - off[o]) > 80) left.push(o);
        if (x > splitX + 30 && off[o] < 60 && off[o + 1] < 60 && off[o + 2] < 60) right.push(o);
      }
    }
    expect(left.length).toBeGreaterThan(200);
    expect(right.length).toBeGreaterThan(200);
    expect(meanLum(on, left)).toBeGreaterThan(180);
    expect(meanLum(on, right)).toBeLessThan(80);
  });

  it("без светлых мест маска пустая и рендер не меняется", () => {
    const off = render(post({ autoContrast: false, backgroundAssetId: "dark" }));
    const on = render(post({ backgroundAssetId: "dark" }));
    let diff = 0;
    for (let i = 0; i < off.length; i += 401) if (Math.abs(off[i] - on[i]) > 4) diff++;
    expect(diff).toBe(0);
  });

  it("крупные даты с явным белым цветом поля инверсируются (регрессия: accent/override не базовый)", () => {
    const base = defaultPostData(notice);
    base.fields.title = { ru: "Поддержка на каникулах", en: "Support on holidays" };
    base.composition = "top";
    base.backgroundAssetId = "half";
    base.grainOn = false;
    base.dates = { mode: "range", items: [{ day: "31", month: 12 }, { day: "10", month: 1 }] };
    base.colors = { value: "white" };
    const off = render({ ...base, autoContrast: false }, "ru", notice);
    const on = render(base, "ru", notice);
    const splitX = (960 / 1600) * 1080;
    const changed: number[] = [];
    for (let y = 400; y < 1080; y++) {
      for (let x = Math.round(splitX) + 30; x < 1080; x++) {
        const o = (y * 1080 + x) * 4;
        if (Math.abs(on[o] - off[o]) > 80) changed.push(o);
      }
    }
    expect(changed.length).toBeGreaterThan(200);
    expect(meanLum(on, changed)).toBeLessThan(100);
    // Зелёный акцент не инвертируется: без override числа остаются акцентными
    const accent = defaultPostData(notice);
    accent.fields.title = { ru: "Поддержка на каникулах", en: "Support on holidays" };
    accent.composition = "top";
    accent.backgroundAssetId = "half";
    accent.grainOn = false;
    accent.dates = { mode: "range", items: [{ day: "31", month: 12 }, { day: "10", month: 1 }] };
    const aOff = render({ ...accent, autoContrast: false }, "ru", notice);
    const aOn = render(accent, "ru", notice);
    let adiff = 0;
    for (let y = 400; y < 1080; y++) {
      for (let x = 0; x < 1080; x++) {
        const o = (y * 1080 + x) * 4;
        if (Math.abs(aOn[o] - aOff[o]) > 40) adiff++;
      }
    }
    expect(adiff).toBeLessThan(200);
  });

  it("выключенный флаг повторяет прежний рендер", () => {
    const off = render(post({ autoContrast: false }));
    const on = render(post({}));
    let diff = 0;
    for (let i = 0; i < off.length; i += 17) if (Math.abs(off[i] - on[i]) > 40) diff++;
    expect(diff).toBeGreaterThan(400);
  });
});

describe("маска светлых мест", () => {
  it("белый круг на тёмном: альфа внутри 1, снаружи 0", () => {
    const src = createCanvas(400, 400);
    const c = src.getContext("2d");
    c.fillStyle = "#141A12";
    c.fillRect(0, 0, 400, 400);
    c.fillStyle = "#FFFFFF";
    c.beginPath();
    c.arc(200, 200, 100, 0, 7);
    c.fill();
    const mask = lightMaskFromImage(env, src, 400, 400, true)!;
    const md = mask.getContext("2d").getImageData(0, 0, 400, 400).data;
    expect(md[(200 * 400 + 200) * 4 + 3]).toBeGreaterThan(240);
    expect(md[(50 * 400 + 50) * 4 + 3]).toBe(0);
    // Для тёмного текста наоборот: маска на тёмной части
    const maskDark = lightMaskFromImage(env, src, 400, 400, false)!;
    const dd = maskDark.getContext("2d").getImageData(0, 0, 400, 400).data;
    expect(dd[(50 * 400 + 50) * 4 + 3]).toBeGreaterThan(240);
    expect(dd[(200 * 400 + 200) * 4 + 3]).toBe(0);
  });
});
