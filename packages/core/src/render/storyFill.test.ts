/**
 * Сторис (tall): главный объект/картинка заполняют свободное место под заголовком.
 * Меряем площадь объекта разницей «рендер с объектом − без него» в нижней половине холста.
 * Заодно пишем контактный лист до/после в build/story_before_after.png.
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { renderPost } from "./engine";
import { defaultPostData } from "./post";
import { layoutClassOf } from "./types";
import type { DecorItem, PostData, RenderEnv, Template } from "./types";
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
  const obj = createCanvas(800, 800);
  const o = obj.getContext("2d");
  o.fillStyle = "#3BE15A";
  o.beginPath();
  o.roundRect(120, 120, 560, 560, 90);
  o.fill();
  o.fillStyle = "#0E110F";
  o.fillRect(300, 300, 200, 200);
  const shot = createCanvas(700, 900);
  const s = shot.getContext("2d");
  s.fillStyle = "#2244CC";
  s.fillRect(0, 0, 700, 900);
  s.fillStyle = "#FFFFFF";
  s.fillRect(60, 60, 580, 300);
  const logoImg = createCanvas(240, 100);
  const lg = logoImg.getContext("2d");
  lg.fillStyle = "#3BE15A";
  lg.beginPath();
  lg.roundRect(0, 0, 110, 100, 24);
  lg.fill();
  logos = { primary: logoImg, onLight: logoImg, onGreen: logoImg };
  images = { obj, shot };
});

const storyFormat = (t: Template) => t.formats.map((id) => formats.find((f) => f.id === id)).find((f) => f && layoutClassOf(f) === "tall");

function withAssets(t: Template, data: PostData, objId: string | null = "obj"): PostData {
  const d: PostData = JSON.parse(JSON.stringify(data));
  for (const f of t.fields) {
    if (f.type === "asset") d.fields[f.id] = { assetId: objId, scale: 1, dx: 0, dy: 0 };
    if (f.type === "photo") d.fields[f.id] = { assetId: "shot", scale: 1, dx: 0, dy: 0 };
  }
  return d;
}

const render = (t: Template, fid: string, data: PostData) => {
  const format = formats.find((f) => f.id === fid)!;
  const canvas = createCanvas(format.width!, format.height!);
  const { issues } = renderPost(canvas.getContext("2d"), env, { brand, template: t, format, lang: "ru", data, images, logos, assets: {} });
  return { issues, canvas };
};

/** Копия шаблона с выключенным storyFill у всех object/image в раскладках */
const noFill = (t: Template): Template => {
  const n: Template = JSON.parse(JSON.stringify(t));
  const maps = [n.layouts, ...(n.compositions ?? []).map((c) => c.layouts)];
  for (const m of maps)
    for (const l of Object.values(m))
      for (const el of l?.elements ?? []) if (el.type === "object" || el.type === "image") el.storyFill = false;
  return n;
};

/** Есть ли в выбранной раскладке объект/картинка верхнего уровня */
const hasFillable = (t: Template, compId: string | undefined, fid: string): boolean => {
  const layouts = (t.compositions?.find((c) => c.id === compId) ?? t.compositions?.[0])?.layouts ?? t.layouts;
  const fmt = formats.find((f) => f.id === fid)!;
  const l = layouts[fid] ?? layouts[layoutClassOf(fmt)];
  return !!l?.elements.some((e) => (e.type === "object" || e.type === "image") && !e.parent && e.storyFill !== false);
};

/** Число отличающихся пикселей в заданной области */
function diffIn(a: any, b: any, x: number, y: number, w: number, h: number): number {
  const da = a.getContext("2d").getImageData(x, y, w, h).data;
  const db = b.getContext("2d").getImageData(x, y, w, h).data;
  let n = 0;
  for (let i = 0; i < da.length; i += 4) {
    if (Math.abs(da[i] - db[i]) > 24 || Math.abs(da[i + 1] - db[i + 1]) > 24 || Math.abs(da[i + 2] - db[i + 2]) > 24) n++;
  }
  return n;
}

/** Число отличающихся пикселей в нижней половине холста */
function diffArea(a: any, b: any): number {
  const w = a.width, h = a.height;
  return diffIn(a, b, 0, h >> 1, w, h - (h >> 1));
}

const bad = (issues: { code: string }[]) => issues.filter((i) => ["overflow", "tooLong", "smallFont"].includes(i.code));

const compsOf = (t: Template) => t.compositions ?? [{ id: undefined as unknown as string, title: "Основная", layouts: t.layouts }];

describe("сторис: объект заполняет место под заголовком", () => {
  for (const t of templates) {
    const f = storyFormat(t);
    if (!f) continue;
    for (const c of compsOf(t)) {
      it(`${t.id}${c.id ? "/" + c.id : ""}: объект/картинка заметно крупнее`, () => {
        if (!hasFillable(t, c.id, f.id)) return;
        const data = withAssets(t, { ...defaultPostData(t), composition: c.id });
        const noObj = { ...data, fields: Object.fromEntries(Object.entries(data.fields).map(([k, v]) => [k, v && typeof v === "object" && "assetId" in (v as object) ? { ...(v as object), assetId: null } : v])) } as PostData;
        const t0 = noFill(t);
        const base = render(t0, f.id, data);
        const fill = render(t, f.id, data);
        const empty = render(t, f.id, noObj);
        const areaBase = diffArea(base.canvas, empty.canvas);
        const areaFill = diffArea(fill.canvas, empty.canvas);
        const freePx = f.width! * f.height! * 0.5;
        expect(bad(fill.issues), JSON.stringify(fill.issues)).toEqual([]);
        expect(
          areaFill >= areaBase * 1.25 || areaFill >= freePx * 0.3,
          `${t.id}: area base=${areaBase} fill=${areaFill} (free=${freePx})`,
        ).toBe(true);
      });
    }
  }

  it("заголовок не перекрыт объектом/картинкой", () => {
    for (const t of templates) {
      const f = storyFormat(t);
      if (!f) continue;
      for (const c of compsOf(t)) {
        if (!hasFillable(t, c.id, f.id)) continue;
        const layouts = (t.compositions?.find((x) => x.id === c.id) ?? t.compositions?.[0])?.layouts ?? t.layouts;
        const lay = layouts[f.id] ?? layouts[layoutClassOf(f)];
        const fillable = lay?.elements.find((e) => (e.type === "object" || e.type === "image") && !e.parent && e.storyFill !== false);
        if (!fillable || !("box" in fillable)) continue;
        const W = f.width!, H = f.height!;
        const safe = f.safe ? { x: f.safe.left, y: f.safe.top, w: W - f.safe.left - f.safe.right, h: H - f.safe.top - f.safe.bottom } : { x: W * 0.05, y: H * 0.05, w: W * 0.9, h: H * 0.9 };
        const elTop = safe.y + fillable.box.y * safe.h;
        // Ряды, где реально лежит текст стеков ВЫШЕ элемента (по box раскладки):
        // считаем разницей «с текстом / без текста» внутри их прямоугольников
        const bands = lay!.elements
          .filter((e) => e.type === "stack" && !e.parent && safe.y + (e.box.y + e.box.h) * safe.h <= elTop + 2)
          // +0.12H снизу: текст может выходить за низ своего box (autofit/valign)
          .map((e) => ({ x: Math.round(safe.x + e.box.x * safe.w), y: Math.round(safe.y + e.box.y * safe.h), w: Math.round(e.box.w * safe.w), h: Math.round(e.box.h * safe.h + 0.12 * H) }));
        if (!bands.length) continue;
        const data = withAssets(t, { ...defaultPostData(t), composition: c.id });
        const noObj = { ...data, fields: Object.fromEntries(Object.entries(data.fields).map(([k, v]) => [k, v && typeof v === "object" && "assetId" in (v as object) ? { ...(v as object), assetId: null } : v])) } as PostData;
        const noText = { ...noObj, fields: Object.fromEntries(Object.entries(noObj.fields).map(([k, v]) => [k, v && typeof v === "object" && "ru" in (v as object) ? { ru: "", en: "" } : v])) } as PostData;
        const empty = render(t, f.id, noObj).canvas;
        const silent = render(t, f.id, noText).canvas;
        const fill = render(t, f.id, data).canvas;
        // Шаблоны, где текст сам смещается при появлении объекта (promo-offer, service-notice: блок под заголовком уезжает вверх без пустой модели/даты),
        // сравнение «с объектом / без» видит сдвиг текста, а не перекрытие. Для них строки с текстом берём из рендера
        // с объектом, а перекрытие ищем как объект в этих строках при выключенном тексте (лист «объект без текста»)
        const textMoves = t.id === "promo-offer" || t.id === "service-notice";
        const objOnly = textMoves ? render(t, f.id, withAssets(t, { ...noText, composition: c.id })).canvas : null;
        for (const b of bands) {
          // строки, где текст реально отличает картинку от пустого текста
          for (let y = b.y; y < b.y + b.h; y += 4) {
            const h = Math.min(4, b.y + b.h - y);
            if (objOnly) {
              if (diffIn(fill, objOnly, b.x, y, b.w, h) < 20) continue;
              expect(diffIn(objOnly, silent, b.x, y, b.w, h), `${t.id}${c.id ? "/" + c.id : ""}: объект перекрыл заголовок в y≈${Math.round((y / H) * 100)}%`).toBe(0);
              continue;
            }
            if (diffIn(empty, silent, b.x, y, b.w, h) < 20) continue; // в этой строке текста нет
            const d = diffIn(fill, empty, b.x, y, b.w, h);
            expect(d, `${t.id}${c.id ? "/" + c.id : ""}: объект перекрыл заголовок в y≈${Math.round((y / H) * 100)}%`).toBe(0);
          }
        }
      }
    }
  });

  it("контактный лист до/после", () => {
    const cells: { title: string; a: any; b: any }[] = [];
    for (const t of templates) {
      const f = storyFormat(t);
      if (!f) continue;
      const c = compsOf(t)[0];
      const data = withAssets(t, { ...defaultPostData(t), composition: c.id });
      cells.push({ title: `${t.id} · ${c.title}`, a: render(noFill(t), f.id, data).canvas, b: render(t, f.id, data).canvas });
    }
    const tw = 200;
    const th = Math.round((tw * 1920) / 1080);
    const sheet = createCanvas(tw * 2 + 30, (th + 24) * cells.length + 40);
    const ctx = sheet.getContext("2d");
    ctx.fillStyle = "#222";
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.fillStyle = "#FFF";
    ctx.font = "16px sans-serif";
    ctx.fillText("ДО → ПОСЛЕ", 10, 24);
    cells.forEach((cell, i) => {
      const y = 34 + i * (th + 24);
      ctx.drawImage(cell.a, 0, y, tw, th);
      ctx.drawImage(cell.b, tw + 20, y, tw, th);
      ctx.fillStyle = "#9f9";
      ctx.fillText(cell.title, 6, y + 14);
    });
    fs.mkdirSync(path.join(ROOT,"build"),{recursive:true});
    fs.writeFileSync(path.join(ROOT,"build/story_before_after.png"), sheet.toBuffer("image/png"));
    expect(cells.length).toBeGreaterThan(5);
  });
});
