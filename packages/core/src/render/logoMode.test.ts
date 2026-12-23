/** Вписанное лого и плашки под заголовком. */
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
/** events-team/full: у широкого формата движок сам опускает заголовок вниз (lowerEvent), лого остаётся сверху и к тексту не привязано */
const loweredByEngine = (t: Template, comp?: string) => t.id === "events-team" && comp === "full";
const anchored = (t: Template, fid: string, comp?: string) => !loweredByEngine(t, comp) && layoutOf(t, fid, comp).elements.some((e) => e.type === "stack" && !e.parent && e.logoAvoid === "top" && e.valign === "top");
/** Заголовок верхнего блока выровнен по центру (текст не у левого края) */
const centeredTitle = (t: Template, fid: string, comp?: string) =>
  layoutOf(t, fid, comp).elements.some((e) => e.type === "stack" && !e.parent && e.logoAvoid === "top" && (e.align ?? t.defaultAlign) === "center");
/** Картинка во всю рамку: фон под лого неоднородный, проверка «под лого чисто» к ней не применима */
const fullBleed = (t: Template, fid: string, comp?: string) => loweredByEngine(t, comp) || layoutOf(t, fid, comp).elements.some((e) => e.type === "image" && e.box.y === 0 && e.box.h >= 0.99);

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

describe("Плашки логотипов под текстом", () => {
  for (const t of templates) {
    it(t.id + ": плашки внутри безопасной зоны во всех композициях", () => {
      for (const fid of fmtsOf(t)) for (const c of compsOf(t)) {
        const tag = [t.id, fid, c].join("/");
        const { canvas, format, issues } = render(t, fid, markLogos(), { logoMode: "hang", partnerLogo: "obj" }, c);
        const box = markBox(canvas)!;
        const s = format.safe!;
        expect(box, tag).not.toBeNull();
        expect(box.y0, tag).toBeGreaterThanOrEqual(s.top);
        expect(box.y1, tag).toBeLessThanOrEqual(canvas.height - s.bottom);
        expect(box.x0, tag).toBeGreaterThanOrEqual(s.left);
        expect(box.x1, tag).toBeLessThanOrEqual(canvas.width - s.right);
        expect(issues.filter(i => i.code === "overflow"), tag).toEqual([]);
      }
    });
  }
  it("направление плашек и положение относительно заголовка независимы", () => {
    const t = templates.find(t => t.id === "guide-doc")!;
    images.firstPartner = solid("#FF00FF");
    for (const badgeLayout of ["column", "row"] as const) {
      for (const badgePosition of ["below", "above"] as const) {
        const { canvas, format } = render(t, "square", markLogos(), {
          logoMode: "hang", partnerLogos: ["firstPartner"], badgeLayout, badgePosition,
        });
        const b = markBox(canvas)!;
        expect(b.x1 - b.x0 > b.y1 - b.y0).toBe(badgeLayout === "row");
        expect(b.y0 < format.safe!.top + 30).toBe(badgePosition === "above");
      }
    }
  });
  it.each(["square", "portrait", "story", "wide"])("%s: GP и два партнёра стоят столбиком ниже текста во всех углах", (fid) => {
    const t = templates.find(t => t.id === "guide-doc")!;
    images.firstPartner = solid("#FF00FF");
    images.secondPartner = solid("#FF00FF");
    const text = render(t, fid, blankLogos(), { logoOn: false });
    const d = px(text.canvas);
    // В этом макете последняя строка белая, модель зелёная.
    let last = 0;
    for (let y = 0; y < text.canvas.height * 0.4; y++) for (let x = 0; x < text.canvas.width; x++) {
      const i = (y * text.canvas.width + x) * 4;
      if (d[i] > 170 && d[i + 2] > 170) last = y;
    }
    for (const badgeCorner of CORNERS) {
      const over = { logoMode: "hang" as const, badgeCorner, partnerLogos: ["firstPartner", "secondPartner"] };
      const { canvas, format, issues } = render(t, fid, markLogos(), over);
      const b = markBox(canvas)!;
      const s = format.safe!;
      const scale = canvas.width / 1080;
      const dx = badgeCorner.endsWith("l") ? b.x0 - s.left : canvas.width - s.right - b.x1;
      const k = (b.x1 - b.x0) / (48 * 1.8);
      expect(Math.abs(dx - 24 * k)).toBeLessThan(2);
      expect(Math.abs(b.y1 - b.y0 - 240 * k)).toBeLessThan(6);
      const pixels = px(canvas);
      const runs: number[] = [];
      let prev = false;
      for (let y = b.y0; y < b.y1; y++) {
        const i = (y * canvas.width + Math.floor((b.x0 + b.x1) / 2)) * 4;
        const mark = pixels[i] > 240 && pixels[i + 1] < 20 && pixels[i + 2] > 240;
        if (mark && !prev) runs.push(y);
        prev = mark;
      }
      expect(runs).toHaveLength(3);
      expect(b.y0 - 16 * k - last).toBeGreaterThanOrEqual(32 * scale - 2);
      if (badgeCorner.startsWith("b")) expect(Math.abs(canvas.height - s.bottom - b.y1 - 16 * k)).toBeLessThan(2);
      else expect(Math.abs(b.y0 - 16 * k - last - 1 - 32 * scale)).toBeLessThan(3);
      expect(issues.filter(i => i.code === "overflow")).toEqual([]);
    }
  });

  it("партнёр остаётся в плашке при отключении GP", () => {
    const t = templates.find(t => t.id === "guide-doc")!;
    const over = { logoMode: "hang" as const, logoOn: false, partnerLogo: "obj" };
    const a = render(t, "square", markLogos(), over);
    expect(markBox(a.canvas)).toBeNull();
    const partner = solid("#FF00FF");
    images.partner = partner;
    const b = render(t, "square", markLogos(), { ...over, partnerLogo: "partner" });
    expect(markBox(b.canvas)?.x0).toBe(a.format.safe!.left + 24);
  });

  it("гайд: 32 px от текста, поля 24×16, промежуток 16, угол не влияет на плашки", () => {
    const t = templates.find(t => t.id === "guide-doc")!;
    const over = { logoMode: "hang" as const, partnerLogo: "obj" };
    const a = render(t, "square", markLogos(), { ...over, logoPos: "tr" });
    const b = render(t, "square", markLogos(), { ...over, logoPos: "bl" });
    expect(same(px(a.canvas), px(b.canvas))).toBe(true);
    const box = markBox(a.canvas)!;
    expect(Math.abs(box.x0 - a.format.safe!.left - 24)).toBeLessThanOrEqual(1);
    expect(box.y1 - box.y0).toBeCloseTo(48, 0);
    const d = px(a.canvas);
    const bg = [d[0], d[1], d[2]];
    const ink = (x: number, y: number) => isInk(d, (y * a.canvas.width + x) * 4, bg);
    const mid = box.x0 + 22;
    expect(ink(mid, box.y0 - 16)).toBe(true);
    expect(ink(mid, box.y0 - 17)).toBe(false);
    expect(ink(mid, box.y1 + 15)).toBe(true);
    expect(ink(mid, box.y1 + 16)).toBe(false);
    expect(ink(mid, box.y1 + 32)).toBe(true);
    let last = box.y0 - 17;
    while (last > 0 && !Array.from({ length: a.canvas.width }, (_, x) => x).some(x => ink(x, last))) last--;
    expect(Math.abs(box.y0 - 16 - last - 1 - 32)).toBeLessThanOrEqual(2);
  });
});

describe("logoMode: лого в любом углу у границ безопасной зоны", () => {
  for (const t of templates) {
    for (const mode of ["inline"] as LogoMode[]) {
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
              expect(box!.y0, tag).toBeGreaterThanOrEqual(s.top - 1);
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
