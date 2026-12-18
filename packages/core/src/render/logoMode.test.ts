/**
 * Режим логотипа. inline (по умолчанию): лого в правом верхнем углу безопасной зоны, верх лого на уровне верха заглавных
 * первой строки заголовка, строки рядом с лого уже на ширину лого и единый зазор. hang: маленькое лого висит над заголовком
 * в верхнем поле холста, текст стоит там же, где в inline. Положение текста не зависит ни от режима, ни от угла лого.
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { renderPost } from "./engine";
import { defaultPostData } from "./post";
import { layoutClassOf, type LogoMode, type LogoPos, type PostData, type RenderEnv, type Template } from "./types";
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
  return { canvas, issues, format };
}

const px = (canvas: any) => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data as Uint8ClampedArray;
const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;
const isInk = (d: Uint8ClampedArray, i: number, bg: number[]) => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 60;

/** Рамка пикселей цвета метки #FF00FF */
function markBox(canvas: any) {
  const { width, height } = canvas;
  const d = px(canvas);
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

/** Верхняя строка пикселей текста: левая половина холста (или только первая буква, если задана ширина окна), логотипы прозрачные */
function textTop(canvas: any, safeLeft: number, windowW?: number, centered = false): number {
  const { width, height } = canvas;
  const d = px(canvas);
  const bg = [d[0], d[1], d[2]];
  const x1 = windowW ? safeLeft + windowW : centered ? width - safeLeft : width / 2 - 20;
  for (let y = 0; y < height; y++) {
    for (let x = safeLeft; x < x1; x++) if (isInk(d, (y * width + x) * 4, bg)) return y;
  }
  return -1;
}

/** Первый непустой пиксель в рамке (фон однородный: под лого нет ни текста, ни объектов) */
function inkIn(canvas: any, r: { x0: number; y0: number; x1: number; y1: number }): { x: number; y: number } | null {
  const { width, height } = canvas;
  const d = px(canvas);
  const bg = [d[0], d[1], d[2]];
  for (let y = Math.max(0, r.y0); y < Math.min(height, r.y1); y++) {
    for (let x = Math.max(0, r.x0); x < Math.min(width, r.x1); x++) if (isInk(d, (y * width + x) * 4, bg)) return { x, y };
  }
  return null;
}

const compsOf = (t: Template) => (t.compositions?.length ? t.compositions.map((c) => c.id) : [undefined]);
const FORMATS = ["square", "portrait", "story", "wide", "slide"];
const fmtsOf = (t: Template) => FORMATS.filter((f) => t.formats.includes(f));

/** Раскладка, как её выбирает движок */
function layoutOf(t: Template, fid: string, comp?: string) {
  const format = formats.find((f) => f.id === fid)!;
  const layouts = (t.compositions?.find((c) => c.id === comp) ?? t.compositions?.[0])?.layouts ?? t.layouts;
  return layouts[format.id] ?? layouts[layoutClassOf(format)] ?? t.layouts[format.id] ?? t.layouts[layoutClassOf(format)]!;
}
/** Заголовок стоит сверху и привязан к лого (logoAvoid: top) */
const anchored = (t: Template, fid: string, comp?: string) => layoutOf(t, fid, comp).elements.some((e) => e.type === "stack" && !e.parent && e.logoAvoid === "top" && e.valign === "top");
/** Заголовок верхнего блока выровнен по центру (текст не у левого края) */
const centeredTitle = (t: Template, fid: string, comp?: string) =>
  layoutOf(t, fid, comp).elements.some((e) => e.type === "stack" && !e.parent && e.logoAvoid === "top" && (e.align ?? t.defaultAlign) === "center");
/** Картинка во всю рамку: фон под лого неоднородный, проверка «под лого чисто» к ней не применима */
const fullBleed = (t: Template, fid: string, comp?: string) => layoutOf(t, fid, comp).elements.some((e) => e.type === "image" && e.box.y === 0 && e.box.h >= 0.99);

describe("logoMode: по умолчанию inline, лого справа сверху", () => {
  for (const t of templates) {
    it(`${t.id}: без полей logoMode и logoPos рендер равен inline + tr, лого у правого верхнего угла безопасной зоны`, () => {
      for (const fid of fmtsOf(t)) {
        for (const c of compsOf(t)) {
          const a = render(t, fid, markLogos(), {}, c);
          const b = render(t, fid, markLogos(), { logoMode: "inline", logoPos: "tr" }, c);
          const tag = `${t.id}/${fid}/${c}`;
          expect(same(px(a.canvas), px(b.canvas)), tag).toBe(true);
          const s = a.format.safe!;
          const box = markBox(a.canvas)!;
          expect(box, tag).not.toBeNull();
          expect(Math.abs(box.x1 - (a.format.width! - s.right)), tag).toBeLessThanOrEqual(1);
          if (!anchored(t, fid, c)) expect(Math.abs(box.y0 - s.top), tag).toBeLessThanOrEqual(1);
        }
      }
    });
  }
});

describe("logoMode inline: верх лого = верх текста, текст не заходит под лого", () => {
  for (const t of templates) {
    it(`${t.id}: верх лого на уровне верха заглавных первой строки (допуск 2 px), рядом с лого чисто, лого в безопасной зоне`, () => {
      for (const fid of fmtsOf(t)) {
        for (const c of compsOf(t)) {
          const tag = `${t.id}/${fid}/${c}`;
          const m = render(t, fid, markLogos(), {}, c);
          const blank = render(t, fid, blankLogos(), {}, c);
          const box = markBox(m.canvas)!;
          const s = m.format.safe!;
          if (anchored(t, fid, c)) {
            // верх заглавной первой буквы: окно в ширину буквы, выносные элементы вторых букв не мешают
            // (у заголовка по центру окно на всю ширину и допуск на выносные элементы)
            const ctr = centeredTitle(t, fid, c);
            const top = textTop(blank.canvas, s.left, ctr ? undefined : Math.round(0.05 * m.format.width!), ctr);
            expect(Math.abs(box.y0 - top), `${tag}: лого ${box.y0}, текст ${top}`).toBeLessThanOrEqual(ctr ? 8 : 2);
          }
          // зазор до лого: единый модуль бренда (32 px на холсте 1080), проверяем с запасом
          const gap = Math.round(24 * Math.max(0.45, Math.min(1.8, m.format.width! / 1080)));
          if (!fullBleed(t, fid, c)) expect(inkIn(blank.canvas, { x0: box.x0 - gap, y0: box.y0, x1: box.x1 + gap, y1: box.y1 }), tag).toBeNull();
          expect(box.x0, tag).toBeGreaterThanOrEqual(s.left - 1);
          expect(box.x1, tag).toBeLessThanOrEqual(m.format.width! - s.right + 1);
          expect(box.y0, tag).toBeGreaterThanOrEqual(s.top - 1);
          expect(box.y1, tag).toBeLessThanOrEqual(m.format.height! - s.bottom + 1);
          expect(m.issues.filter((i) => i.code === "overflow"), tag).toEqual([]);
        }
      }
    });
  }
});

describe("logoMode: текст стоит на месте при переключении inline и hang", () => {
  for (const t of templates) {
    it(`${t.id}: при углах по умолчанию текст в обоих режимах совпадает пиксель в пиксель`, () => {
      for (const fid of fmtsOf(t)) {
        for (const c of compsOf(t)) {
          const a = render(t, fid, blankLogos(), { logoMode: "inline" }, c);
          const b = render(t, fid, blankLogos(), { logoMode: "hang" }, c);
          expect(same(px(a.canvas), px(b.canvas)), `${t.id}/${fid}/${c}`).toBe(true);
        }
      }
    });

    it(`${t.id}: верх текста одинаков во всех режимах и углах, hang висит над текстом`, () => {
      for (const fid of fmtsOf(t)) {
        for (const c of compsOf(t)) {
          if (!anchored(t, fid, c)) continue;
          const tag = `${t.id}/${fid}/${c}`;
          const s = formats.find((f) => f.id === fid)!.safe!;
          const ctr = centeredTitle(t, fid, c);
          const capWindow = ctr ? undefined : Math.round(0.05 * formats.find((f) => f.id === fid)!.width!);
          const ref = textTop(render(t, fid, blankLogos(), {}, c).canvas, s.left, capWindow, ctr);
          expect(ref, tag).toBeGreaterThanOrEqual(s.top - (ctr ? 8 : 2));
          const tops = new Map<LogoPos, number>();
          for (const mode of ["inline", "hang"] as LogoMode[]) {
            for (const pos of CORNERS) {
              // при левых углах первая строка начинается правее лого и в окне другие буквы: верх ловит выносные элементы (до 8 px)
              const top = textTop(render(t, fid, blankLogos(), { logoMode: mode, logoPos: pos }, c).canvas, s.left, pos === "tl" ? undefined : capWindow, ctr);
              if (pos === "tl" || ctr) expect(Math.abs(top - ref), `${tag}/${mode}/${pos}`).toBeLessThanOrEqual(8);
              else expect(Math.abs(top - s.top), `${tag}/${mode}/${pos}`).toBeLessThanOrEqual(2);
              if (mode === "inline") tops.set(pos, top);
              else if (pos !== "tl") expect(top, tag).toBe(tops.get(pos));
            }
          }
          for (const pos of ["tl", "tr"] as LogoPos[]) {
            const box = markBox(render(t, fid, markLogos(), { logoMode: "hang", logoPos: pos }, c).canvas)!;
            expect(box.y0, `${tag}/hang/${pos}`).toBeGreaterThanOrEqual(0);
            expect(box.y1, `${tag}/hang/${pos}`).toBeLessThanOrEqual(ref);
          }
        }
      }
    });
  }
});

describe("logoMode: лого в любом углу у границ безопасной зоны", () => {
  for (const t of templates) {
    for (const mode of ["inline", "hang"] as LogoMode[]) {
      it(`${t.id} (${mode}): углы стоят у границ безопасной зоны`, () => {
        for (const fid of ["square", "story", "wide"].filter((f) => t.formats.includes(f))) {
          for (const c of compsOf(t)) {
            for (const pos of CORNERS) {
              const r = render(t, fid, markLogos(), { logoPos: pos, logoMode: mode }, c);
              const s = r.format.safe!;
              const box = markBox(r.canvas);
              const tag = `${t.id}/${fid}/${c}/${pos}/${mode}`;
              expect(box, tag).not.toBeNull();
              expect(box!.x0, tag).toBeGreaterThanOrEqual(s.left - 1);
              expect(box!.x1, tag).toBeLessThanOrEqual(r.format.width! - s.right + 1);
              expect(box!.y1, tag).toBeLessThanOrEqual(r.format.height! - s.bottom + 1);
              // inline и нижние углы hang целиком в безопасной зоне; верхние углы hang висят в поле над ней
              if (mode === "inline" || pos[0] === "b" || !anchored(t, fid, c)) expect(box!.y0, tag).toBeGreaterThanOrEqual(s.top - 1);
              else expect(box!.y0, tag).toBeGreaterThanOrEqual(0);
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

it("гайд: две строки без одинокого акцента при обоих верхних углах, крупный заголовок 16:9", () => {
  const t = templates.find(t => t.id === "guide-doc")!;
  expect(t.formats).toContain("wide");
  expect(t.formats).not.toContain("slide");
  for (const fid of ["square", "wide"]) {
    for (const logoPos of ["tl", "tr"] as const) {
      const { canvas, format } = render(t, fid, blankLogos(), { logoPos });
      const d = px(canvas);
      const bg = [d[0], d[1], d[2]];
      const rows: { top: number; bottom: number; left: number; right: number }[] = [];
      for (let y = 0; y < format.height! * 0.4; y++) {
        for (let x = 0; x < canvas.width; x++) {
          if (!isInk(d, (y * canvas.width + x) * 4, bg)) continue;
          let row = rows[rows.length - 1];
          if (!row || row.bottom + 5 < y) rows.push(row = { top: y, bottom: y, left: x, right: x });
          row.bottom = y;
          row.left = Math.min(row.left, x);
          row.right = Math.max(row.right, x);
        }
      }
      expect(rows, fid + logoPos).toHaveLength(2);
      expect(Math.abs(rows[0].left - rows[1].left)).toBeLessThan(12);
      for (const row of rows) expect(row.right - row.left).toBeGreaterThan(canvas.width * 0.52);
    }
  }
});

it("в широком гайде нижний правый угол свободен от модели", () => {
  const t = templates.find(t => t.id === "guide-doc")!;
  const over = { logoPos: "br" as const };
  const box = markBox(render(t, "wide", markLogos(), over).canvas)!;
  const { canvas } = render(t, "wide", blankLogos(), over);
  expect(inkIn(canvas, { ...box, x0: box.x0 - 20 })).toBeNull();
});
