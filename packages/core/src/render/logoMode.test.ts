/**
 * Режим логотипа: inline (по умолчанию) вписывает лого в рамку текстового блока,
 * текст при этом стоит на месте при любом угле; hang оставляет прежнее поведение.
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { renderPost } from "./engine";
import { defaultPostData } from "./post";
import type { LogoMode, LogoPos, PostData, RenderEnv, Template } from "./types";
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
const CORNERS: LogoPos[] = ["tl", "tr", "bl", "br"];

function solid(color: string | null) {
  const c = createCanvas(180, 100);
  if (color) {
    const g = c.getContext("2d");
    g.fillStyle = color;
    g.fillRect(0, 0, 180, 100);
  }
  return c;
}

let images: Record<string, any> = {};
const blankLogos = () => ({ primary: solid(null), onLight: solid(null), onGreen: solid(null) });
const markLogos = () => ({ primary: solid("#FF00FF"), onLight: solid("#FF00FF"), onGreen: solid("#FF00FF") });

beforeAll(() => {
  for (const f of brand.fonts.display.files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts.display.family);
  const obj = createCanvas(800, 800);
  const o = obj.getContext("2d");
  o.fillStyle = "#3BE15A";
  o.fillRect(120, 120, 560, 560);
  images = { obj };
});

function dataFor(t: Template, over: Partial<PostData>, comp?: string): PostData {
  const d: PostData = JSON.parse(JSON.stringify(defaultPostData(t)));
  for (const f of t.fields) if (f.type === "asset") d.fields[f.id] = { assetId: "obj", scale: 1, dx: 0, dy: 0 };
  if (comp) d.composition = comp;
  return { ...d, ...over };
}

function render(t: Template, fid: string, logos: Record<string, any>, over: Partial<PostData>, comp?: string) {
  const format = formats.find((f) => f.id === fid)!;
  const canvas = createCanvas(format.width!, format.height!);
  const { issues } = renderPost(canvas.getContext("2d"), env, { brand, template: t, format, lang: "ru", data: dataFor(t, over, comp), images, logos, assets: {} });
  return { canvas, issues, format, shot: () => canvas.toBuffer("image/png").toString("base64") };
}

/** Рамка пикселей цвета метки #FF00FF */
function markBox(canvas: any) {
  const { width, height } = canvas;
  const d = canvas.getContext("2d").getImageData(0, 0, width, height).data;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (d[i] > 240 && d[i + 1] < 20 && d[i + 2] > 240) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

const compsOf = (t: Template) => (t.compositions?.length ? t.compositions.map((c) => c.id) : [undefined]);
const FORMATS = ["square", "story", "wide"];

describe("logoMode: по умолчанию inline", () => {
  for (const t of templates) {
    it(`${t.id}: без поля logoMode рендер равен logoMode=inline`, () => {
      for (const fid of FORMATS.filter((f) => t.formats.includes(f))) {
        for (const c of compsOf(t)) {
          const a = render(t, fid, markLogos(), { logoPos: "bl" }, c).shot();
          const b = render(t, fid, markLogos(), { logoPos: "bl", logoMode: "inline" }, c).shot();
          expect(a, `${t.id}/${fid}/${c}`).toBe(b);
        }
      }
    });
  }
});

describe("logoMode inline: текст не двигается при смене угла", () => {
  for (const t of templates) {
    it(`${t.id}: без видимого лого все четыре угла дают один и тот же текст`, () => {
      for (const fid of FORMATS.filter((f) => t.formats.includes(f))) {
        for (const c of compsOf(t)) {
          const shots = CORNERS.map((pos) => render(t, fid, blankLogos(), { logoPos: pos, logoMode: "inline" }, c).shot());
          expect(new Set(shots).size, `${t.id}/${fid}/${c}`).toBe(1);
        }
      }
    });
  }

  it("hang: у нижнего блока (логотип снизу) текст прежде прыгал, это поведение сохранено", () => {
    const t = templates.find((x) => x.id === "events-team")!;
    const tl = render(t, "square", blankLogos(), { logoPos: "tl", logoMode: "hang" }, "full").shot();
    const bl = render(t, "square", blankLogos(), { logoPos: "bl", logoMode: "hang" }, "full").shot();
    expect(bl).not.toBe(tl);
  });

  it("у верхнего блока inline не меняет прежнюю раскладку (лого уже над текстом), у нижнего резервирует место", () => {
    const t = templates.find((x) => x.id === "events-team")!;
    // лого сверху слева стоит одинаково в обоих режимах
    const a = markBox(render(t, "square", markLogos(), { logoPos: "tl", logoMode: "hang" }).canvas);
    const b = markBox(render(t, "square", markLogos(), { logoPos: "tl", logoMode: "inline" }).canvas);
    expect(a).toEqual(b);
    const hang = render(t, "square", blankLogos(), { logoPos: "tl", logoMode: "hang" }, "full").shot();
    const inline = render(t, "square", blankLogos(), { logoPos: "tl", logoMode: "inline" }, "full").shot();
    expect(inline).not.toBe(hang);
  });
});

describe("logoMode inline: лого в одной строке с заголовком (раскладка из облака)", () => {
  const base = templates.find((x) => x.id === "events-team")!;
  const rowTpl: Template = JSON.parse(JSON.stringify(base));
  for (const c of rowTpl.compositions!) {
    const sq = c.layouts.square!;
    if (c.id !== "top") continue;
    for (const e of sq.elements) {
      if (e.type === "logo") e.box = { x: 0.867, y: 0, w: 0.133, h: 0.078 };
      if (e.type === "stack") e.box = { x: 0, y: 0, w: 0.789, h: 0.29 };
    }
  }

  it("верхнее лого стоит там, где его поставил автор, и совпадает с hang", () => {
    const inline = render(rowTpl, "square", markLogos(), { logoPos: "tl", logoMode: "inline" }, "top");
    const hang = render(rowTpl, "square", markLogos(), { logoPos: "tl", logoMode: "hang" }, "top");
    expect(inline.shot()).toBe(hang.shot());
    const box = markBox(inline.canvas)!;
    const s = inline.format.safe!;
    expect(box.y0).toBeLessThanOrEqual(s.top + 4);
    expect(box.x1).toBeLessThanOrEqual(inline.format.width! - s.right + 1);
  });

  it("текст не двигается при смене угла, нижние углы кладут лого под текст внутри безопасной зоны", () => {
    const shots = CORNERS.map((pos) => render(rowTpl, "square", blankLogos(), { logoPos: pos, logoMode: "inline" }, "top").shot());
    expect(new Set(shots).size).toBe(1);
    for (const pos of ["bl", "br"] as LogoPos[]) {
      const r = render(rowTpl, "square", markLogos(), { logoPos: pos, logoMode: "inline" }, "top");
      const box = markBox(r.canvas)!;
      const s = r.format.safe!;
      expect(box.y0).toBeGreaterThan(s.top + 100);
      expect(box.y1).toBeLessThanOrEqual(r.format.height! - s.bottom + 1);
    }
  });
});

describe("logoMode: лого внутри безопасной зоны, без overflow", () => {
  for (const t of templates) {
    for (const mode of ["inline", "hang"] as LogoMode[]) {
      it(`${t.id} (${mode}): угол лого стоит у границы безопасной зоны`, () => {
        for (const fid of FORMATS.filter((f) => t.formats.includes(f))) {
          for (const c of compsOf(t)) {
            for (const pos of CORNERS) {
              const r = render(t, fid, markLogos(), { logoPos: pos, logoMode: mode }, c);
              const s = r.format.safe!;
              const box = markBox(r.canvas);
              const tag = `${t.id}/${fid}/${c}/${pos}/${mode}`;
              expect(box, tag).not.toBeNull();
              expect(box!.x0, tag).toBeGreaterThanOrEqual(s.left - 1);
              expect(box!.x1, tag).toBeLessThanOrEqual(r.format.width! - s.right + 1);
              expect(box!.y0, tag).toBeGreaterThanOrEqual(s.top - 1);
              expect(box!.y1, tag).toBeLessThanOrEqual(r.format.height! - s.bottom + 1);
              // у левых углов лого стоит ровно на левой границе, у правых на правой
              if (pos.endsWith("l")) expect(Math.abs(box!.x0 - s.left), tag).toBeLessThanOrEqual(1);
              else expect(Math.abs(box!.x1 - (r.format.width! - s.right)), tag).toBeLessThanOrEqual(1);
              expect(r.issues.filter((i) => i.code === "overflow"), tag).toEqual([]);
            }
          }
        }
      });
    }
  }
});
