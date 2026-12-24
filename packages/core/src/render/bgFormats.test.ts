// Фон по форматам: собственный кроп картинки-фона для каждого формата на любых шаблонах
import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { renderPost } from "./engine";
import { defaultPostData, carryOverData } from "./post";
import type { PostData, RenderEnv, Template } from "./types";
import type { BrandTokens } from "../tokens";
import type { FormatItem } from "../library";

const ROOT = path.resolve(__dirname, "../../../..");
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")) as T;

const brand = readJson<BrandTokens>("brand/brand.json");
const formats = readJson<{ items: FormatItem[] }>("formats/formats.json").items;
const template = readJson<Template>("templates/new-feature.json");
const env: RenderEnv = { createCanvas: (w, h) => createCanvas(w, h) };
let images: Record<string, any> = {};

beforeAll(() => {
  for (const f of brand.fonts.display.files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts.display.family);
  const half = createCanvas(1600, 1600);
  const h = half.getContext("2d");
  h.fillStyle = "#141A12";
  h.fillRect(0, 0, 1600, 1600);
  h.fillStyle = "#F4F4EE";
  h.fillRect(960, 0, 640, 1600);
  images = { half };
});

function post(over: Partial<PostData>): PostData {
  const d = defaultPostData(template);
  d.fields.title = { ru: "Поддержка и модерация на каникулах", en: "Support and moderation" };
  d.composition = "top";
  d.backgroundAssetId = "half";
  d.grainOn = false;
  return { ...d, ...over };
}

function render(data: PostData, formatId: string) {
  const format = formats.find((f) => f.id === formatId)!;
  const canvas = createCanvas(format.width!, format.height!);
  renderPost(canvas.getContext("2d"), env, { brand, template, format, lang: "ru", data, images, logos: {}, assets: {} });
  return canvas.getContext("2d").getImageData(0, 0, format.width!, format.height!).data;
}

describe("фон по форматам", () => {
  it("запись для другого формата не меняет рендер", { timeout: 30000 }, () => {
    const base = render(post({}), "square");
    const withOther = render(post({ profileBackgrounds: { story: { bgScale: 2.5, bgDx: 1, bgDy: -1 } } }), "square");
    expect(withOther).toEqual(base);
  });

  it("собственный кроп формата меняет его рендер", () => {
    const base = render(post({}), "square");
    const cropped = render(post({ profileBackgrounds: { square: { bgScale: 2, bgDx: 1, bgDy: 0 } } }), "square");
    let diff = 0;
    for (let i = 0; i < base.length; i += 13) if (Math.abs(base[i] - cropped[i]) > 30) diff++;
    expect(diff).toBeGreaterThan(1000);
  });

  it("авто-контраст следует кропу формата: белая область под заголовком после сдвига", () => {
    const W = 1080;
    // Кроп scale 2 + dx -1 показывает правую (белую) половину картинки на весь кадр
    const crop = { profileBackgrounds: { square: { bgScale: 2, bgDx: -1, bgDy: 0 } } };
    const off = render(post({ autoContrast: false, ...crop }), "square");
    const on = render(post(crop), "square");
    const darkCount = (d: Uint8ClampedArray) => {
      let n = 0;
      for (let y = 60; y < 300; y++) for (let x = 60; x < W - 200; x++) {
        const o = (y * W + x) * 4;
        const lum = (d[o] * 299 + d[o + 1] * 587 + d[o + 2] * 114) / 1000;
        if (lum < 80) n++;
      }
      return n;
    };
    // Белый фон во всём кадре: с авто-контрастом заголовок тёмный, без — белый (невидим)
    expect(darkCount(on)).toBeGreaterThan(darkCount(off) + 2000);
  });

  it("carryOverData переносит кропы на не-profileLogo шаблоны", () => {
    const other = readJson<Template>("templates/sdk-update.json");
    const old = post({ profileBackgrounds: { square: { bgScale: 1.8, bgDx: 0.5, bgDy: -0.3 } } });
    const next = carryOverData(old, template, other);
    expect(next.profileBackgrounds).toEqual({ square: { bgScale: 1.8, bgDx: 0.5, bgDy: -0.3 } });
  });
});
