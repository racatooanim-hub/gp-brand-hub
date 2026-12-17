/**
 * «Фото в рамке»: 3D-рамка с розовым экраном (#F513F3), фото встаёт под неё
 * и видно только в окне экрана (маска по ключу цвета, полутона через альфу).
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { renderPost } from "./engine";
import { defaultPostData } from "./post";
import type { PostData, RenderEnv, Template } from "./types";
import type { BrandTokens } from "../tokens";
import type { FormatItem } from "../library";

const ROOT = path.resolve(__dirname, "../../../..");
const brand = fs.existsSync(path.join(ROOT, "brand/brand.json"))
  ? (JSON.parse(fs.readFileSync(path.join(ROOT, "brand/brand.json"), "utf8")) as BrandTokens)
  : null;

const env: RenderEnv = { createCanvas: (w, h) => createCanvas(w, h) };

// Рамка 400×400: прозрачный фон, серая непрозрачная окантовка толщиной 40,
// внутри — розовый экран; правый верхний угол экрана «под стеклом» (серовато-розовый)
const frame = createCanvas(400, 400);
const fc = frame.getContext("2d");
fc.fillStyle = "#888888";
fc.fillRect(0, 0, 400, 40);
fc.fillRect(0, 360, 400, 40);
fc.fillRect(0, 40, 40, 320);
fc.fillRect(360, 40, 40, 320);
fc.fillStyle = "#F513F3";
fc.fillRect(40, 40, 320, 320);
fc.fillStyle = "rgb(230,160,230)";
fc.fillRect(280, 40, 80, 80);

// Рамка без розового экрана: зелёная окантовка, прозрачный центр
const ring = createCanvas(400, 400);
const rc = ring.getContext("2d");
rc.fillStyle = "#00AA00";
rc.fillRect(0, 0, 400, 40);
rc.fillRect(0, 360, 400, 40);
rc.fillRect(0, 40, 40, 320);
rc.fillRect(360, 40, 40, 320);

const photo = createCanvas(100, 100);
photo.getContext("2d").fillStyle = "#2040FF";
photo.getContext("2d").fillRect(0, 0, 100, 100);

const images: Record<string, any> = { frame, ring, photo };

const format: FormatItem = { id: "sq", title: "Квадрат", use: "", width: 400, height: 400, safe: null, minFont: null, video: null, platformUi: "" };

const tpl = (photoField?: string, field = "frame"): Template => ({
  id: "frame-test",
  title: "Рамка",
  description: "",
  brand: "gp",
  solidBg: true,
  fields: [
    { id: "frame", label: "Рамка", type: "asset" },
    { id: "photo", label: "Фото", type: "photo" },
  ],
  formats: ["sq"],
  visual: { background: { category: "" } },
  layouts: { sq: { elements: [{ type: "object", field, box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, ...(photoField ? { photoField } : {}) }] } },
});

const run = (over: Partial<PostData> = {}, t = tpl("photo"), placeholders = false) => {
  const data: PostData = { ...defaultPostData(t), fields: { frame: { assetId: "frame", scale: 1, dx: 0, dy: 0 }, photo: { assetId: "photo", scale: 1, dx: 0, dy: 0 } }, ...over };
  const canvas = createCanvas(400, 400);
  renderPost(canvas.getContext("2d"), env, { brand: brand!, template: t, format, lang: "ru", data, images, logos: {}, assets: {}, placeholders });
  return canvas;
};
const px = (c: any, x: number, y: number) => Array.from(c.getContext("2d").getImageData(x | 0, y | 0, 1, 1).data) as number[];

describe.skipIf(!brand)("фото в рамке", () => {
  it("рамка скриншота работает как рамка события, без неё остаётся исходное фото", () => {
    const t = tpl();
    t.layouts.sq!.elements = [{ type: "image", field: "photo", frameField: "frame", box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }];
    const framed = run({}, t);
    expect(px(framed, 70, 200)).toEqual(px(run(), 70, 200));
    expect(px(framed, 200, 200)).toEqual(px(run(), 200, 200));
    const plain = run({ fields: { photo: { assetId: "photo", scale: 1, dx: 0, dy: 0 } } }, t);
    expect(px(plain, 70, 200)[2]).toBeGreaterThan(200);
  });

  it("фото видно в экране, рамка серая, угол — фон, розового нет", () => {
    const c = run();
    // центр экрана — синее фото
    const mid = px(c, 200, 200);
    expect(mid[2]).toBeGreaterThan(200);
    expect(mid[0]).toBeLessThan(100);
    // серая окантовка остаётся серой
    const edge = px(c, 70, 200);
    for (const ch of edge.slice(0, 3)) expect(Math.abs(ch - 136)).toBeLessThan(50);
    // прозрачный угол картинки — фон поста (как у рендера без photoField)
    const base = run({}, tpl());
    expect(px(c, 30, 30)).toEqual(px(base, 30, 30));
    // ни одного розового пикселя
    const d = c.getContext("2d").getImageData(0, 0, 400, 400).data;
    for (let i = 0; i < d.length; i += 4) {
      expect(d[i] > 200 && d[i + 2] > 200 && d[i + 1] < 80).toBe(false);
    }
  });

  it("стекло над экраном перекрывает фото частично", () => {
    const c = run();
    // центр «стекла» (img ~320,80 → dest ~286,113): синее фото видно, но приглушено серым
    const glass = px(c, 286, 113);
    expect(glass[2]).toBeGreaterThan(120);
    expect(glass[0]).toBeGreaterThan(100); // серый стекло подмешан
    expect(glass[2]).toBeLessThan(255);
  });

  it("без фото экран не розовый (плейсхолдер/фон)", () => {
    const c = run({ fields: { frame: { assetId: "frame", scale: 1, dx: 0, dy: 0 }, photo: { assetId: null, scale: 1, dx: 0, dy: 0 } } }, tpl("photo"), true);
    const mid = px(c, 200, 200);
    expect(mid[0] > 200 && mid[2] > 200 && mid[1] < 80).toBe(false);
  });

  it("ассет без розового экрана: фото в el.box, рамка поверх", () => {
    const c = run({ fields: { frame: { assetId: "ring", scale: 1, dx: 0, dy: 0 }, photo: { assetId: "photo", scale: 1, dx: 0, dy: 0 } } });
    const mid = px(c, 200, 200);
    expect(mid[2]).toBeGreaterThan(200); // центр — фото
    const edge = px(c, 70, 200);
    expect(edge[1]).toBeGreaterThan(120); // окантовка зелёная
    expect(edge[0]).toBeLessThan(80);
  });
});
