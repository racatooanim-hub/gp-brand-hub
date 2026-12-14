/**
 * Основной объект в place-режиме («В слот»/«Свободно»): рисуется слоем картинок поста,
 * с поворотом/отражением/прозрачностью/цветом. Без place — поведение раскладки не меняется.
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { renderPost } from "./engine";
import { defaultPostData } from "./post";
import type { AssetRef, PostData, RenderEnv, Template } from "./types";
import type { BrandTokens } from "../tokens";
import type { FormatItem } from "../library";

const ROOT = path.resolve(__dirname, "../../../..");
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")) as T;

const brand = readJson<BrandTokens>("brand/brand.json");
const formats = readJson<{ items: FormatItem[] }>("formats/formats.json").items;
const templates = fs
  .readdirSync(path.join(ROOT, "templates"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => readJson<Template>(`templates/${f}`))
  .filter((t) => t.enabled !== false && t.solidBg);

const env: RenderEnv = { createCanvas: (w, h) => createCanvas(w, h) };
let images: Record<string, any> = {};
let logos: Record<string, any> = {};

beforeAll(() => {
  for (const f of brand.fonts.display.files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts.display.family);
  const obj = createCanvas(400, 400);
  const o = obj.getContext("2d");
  // асимметричная фигура: flip/rotate заметно меняют пиксели
  o.fillStyle = "#3BE15A";
  o.beginPath();
  o.roundRect(60, 120, 280, 200, 40);
  o.fill();
  o.fillStyle = "#0E110F";
  o.fillRect(90, 150, 60, 60);
  const logoImg = createCanvas(240, 100);
  logos = { primary: logoImg, onLight: logoImg, onGreen: logoImg };
  images = { obj };
});

const t = templates.find((x) => x.id === "new-feature")!;
const objField = (() => {
  for (const l of Object.values(t.layouts)) {
    const el = l?.elements.find((e) => e.type === "object");
    if (el && el.type === "object") return el.field;
  }
  return "";
})();

const run = (fieldVal: Partial<AssetRef>, over: Partial<PostData> = {}) => {
  const data: PostData = { ...defaultPostData(t), fields: { ...defaultPostData(t).fields, [objField]: { assetId: "obj", scale: 1, dx: 0, dy: 0, ...fieldVal } }, ...over };
  const format = formats.find((f) => f.id === "square")!;
  const canvas = createCanvas(format.width!, format.height!);
  renderPost(canvas.getContext("2d"), env, { brand, template: t, format, lang: "ru", data, images, logos, assets: {} });
  return canvas;
};

const shot = (c: any) => c.toBuffer("image/png").toString("base64");
/** Различия двух холстов в заданной области (возвращает число пикселей) */
const diffIn = (a: any, b: any, x: number, y: number, w: number, h: number) => {
  const da = a.getContext("2d").getImageData(x, y, w, h).data;
  const db = b.getContext("2d").getImageData(x, y, w, h).data;
  let n = 0;
  for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) n++;
  return n;
};

describe("основной объект в place-режиме", () => {
  it("слот: объект в слоте, раскладочный бокс пуст", () => {
    expect(objField).toBeTruthy();
    const base = run({});
    const placed = run({ place: { mode: "slot", slot: "bl", size: 0.4 }, front: true });
    expect(shot(placed)).not.toBe(shot(base));
    // нижний левый угол (слот bl): пиксели изменились
    expect(diffIn(placed, base, 60, 800, 300, 250)).toBeGreaterThan(1000);
  });

  it("свободное положение и размер двигают объект", () => {
    const a = run({ place: { mode: "free", x: 0.5, y: 0.5, size: 0.4 } });
    const b = run({ place: { mode: "free", x: 0.15, y: 0.5, size: 0.4 } });
    const c = run({ place: { mode: "free", x: 0.5, y: 0.5, size: 0.8 } });
    expect(shot(a)).not.toBe(shot(b));
    expect(shot(a)).not.toBe(shot(c));
  });

  it("поворот, отражение и прозрачность меняют пиксели", () => {
    const a = run({ place: { mode: "slot", slot: "c", size: 0.5 } });
    expect(shot(run({ place: { mode: "slot", slot: "c", size: 0.5 }, rotate: 45 }))).not.toBe(shot(a));
    expect(shot(run({ place: { mode: "slot", slot: "c", size: 0.5 }, flip: true }))).not.toBe(shot(a));
    expect(shot(run({ place: { mode: "slot", slot: "c", size: 0.5 }, opacity: 0.4 }))).not.toBe(shot(a));
    // front: под текстом vs поверх — отличаются там, где объект пересекает заголовок сверху
    expect(shot(run({ place: { mode: "slot", slot: "tc", size: 0.9 }, front: true }))).not.toBe(
      shot(run({ place: { mode: "slot", slot: "tc", size: 0.9 }, front: false })),
    );
  });

  it("fx работают и в раскладке (без place)", () => {
    const a = run({});
    expect(shot(run({ rotate: 30 }))).not.toBe(shot(a));
    expect(shot(run({ opacity: 0.5 }))).not.toBe(shot(a));
    expect(shot(run({ flip: true }))).not.toBe(shot(a));
  });
});
