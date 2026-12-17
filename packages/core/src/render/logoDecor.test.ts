/**
 * Углы логотипа, абстракции набора и дополнительные картинки плоских шаблонов,
 * правило «объект касается нижнего края» в сторис.
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { renderPost } from "./engine";
import { defaultPostData } from "./post";
import type { DecorItem, ExtraImage, Issue, LogoPos, PostData, RenderEnv, Template } from "./types";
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
let logos: Record<string, any> = {};
let images: Record<string, any> = {};

beforeAll(async () => {
  for (const f of brand.fonts.display.files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts.display.family);
  const logoImg = createCanvas(240, 100);
  const lg = logoImg.getContext("2d");
  lg.fillStyle = "#3BE15A";
  lg.beginPath();
  lg.roundRect(0, 0, 110, 100, 24);
  lg.fill();
  lg.fillStyle = "#FFFFFF";
  lg.fillRect(130, 10, 100, 80);
  logos = { primary: logoImg, onLight: logoImg, onGreen: logoImg };
  const obj = createCanvas(800, 800);
  const o = obj.getContext("2d");
  o.fillStyle = "#3BE15A";
  o.beginPath();
  o.roundRect(120, 120, 560, 560, 90);
  o.fill();
  o.fillStyle = "#0E110F";
  o.fillRect(300, 300, 200, 200);
  // Полупрозрачная форма с прозрачными углами: для проверки, что перекраска сохраняет альфу
  const soft = createCanvas(200, 200);
  const s = soft.getContext("2d");
  s.fillStyle = "rgba(59,225,90,0.5)";
  s.fillRect(50, 50, 100, 100);
  images = { obj, soft };
  void logos;
});

function withAssets(t: Template, data: PostData): PostData {
  const d: PostData = JSON.parse(JSON.stringify(data));
  for (const f of t.fields) {
    if (f.type === "asset") d.fields[f.id] = { assetId: "obj", scale: 1, dx: 0, dy: 0 };
  }
  return d;
}

const run = (t: Template, fid: string, over: Partial<PostData> = {}, decor?: DecorItem[]) => {
  const format = formats.find((f) => f.id === fid)!;
  const canvas = createCanvas(format.width!, format.height!);
  const { issues } = renderPost(canvas.getContext("2d"), env, {
    brand,
    template: t,
    format,
    lang: "ru",
    data: { ...withAssets(t, defaultPostData(t)), ...over },
    images,
    logos,
    assets: {},
    decor,
  });
  return { issues, shot: () => canvas.toBuffer("image/png").toString("base64"), canvas };
};

const badCodes = (issues: Issue[]) => issues.filter((i) => ["overflow", "tooLong", "smallFont"].includes(i.code));

describe("угол логотипа не ломает текст", () => {
  for (const t of templates) {
    for (const fid of t.formats) {
      for (const pos of ["tl", "tr", "bl", "br"] as LogoPos[]) {
        it(`${t.id} · ${fid} · ${pos}: нет overflow/tooLong`, () => {
          const { issues } = run(t, fid, { logoPos: pos });
          // У левого угла на широких форматах первая строка идёт правее лого в узкой колонке: заголовок может ужаться (tooLong), но не переполнять
          const wideLeft = pos.endsWith("l") && (fid === "wide" || fid === "slide");
          expect(badCodes(issues).filter((i) => !(wideLeft && i.code === "tooLong")), JSON.stringify(issues)).toEqual([]);
        });
      }
    }
  }
  it("угол реально меняет картинку", () => {
    const t = templates.find((x) => x.id === "new-feature")!;
    const tl = run(t, "square", { logoPos: "tl" }).shot();
    for (const pos of ["tr", "bl", "br"] as LogoPos[]) expect(run(t, "square", { logoPos: pos }).shot()).not.toBe(tl);
  });
});

describe("абстракции и дополнительные картинки", () => {
  const t = templates.find((x) => x.id === "new-feature")!;
  const kit: DecorItem[] = [
    { id: "d1", title: "Форма", assetId: "obj", slot: "tr", size: 0.4, layer: "back" },
    { id: "d2", title: "Поверх", assetId: "obj", slot: "bl", size: 0.3, layer: "front" },
  ];
  it("набор и картинка поста рисуются и меняют пиксели", () => {
    const base = run(t, "square");
    const withKit = run(t, "square", {}, kit);
    expect(withKit.shot()).not.toBe(base.shot());
    const withExtra = run(t, "square", { extras: [{ id: "e1", assetId: "obj", x: 0.5, y: 0.5, size: 0.3 }] });
    expect(withExtra.shot()).not.toBe(base.shot());
    // выключение набора возвращает базовую картинку
    expect(run(t, "square", { decorOn: false }, kit).shot()).toBe(base.shot());
    // отключение элемента через правку поста
    expect(run(t, "square", { decor: { d1: { on: false }, d2: { on: false } } }, kit).shot()).toBe(base.shot());
    expect(badCodes(withKit.issues)).toEqual([]);
    expect(badCodes(withExtra.issues)).toEqual([]);
  });

  it("перекраска: цвета различаются, приоритет у правки поста", () => {
    const kitW = kit.map((i) => ({ ...i, color: "white" as const }));
    const kitD = kit.map((i) => ({ ...i, color: "dark" as const }));
    const plain = run(t, "square", {}, kit);
    expect(run(t, "square", {}, kitW).shot()).not.toBe(plain.shot());
    expect(run(t, "square", {}, kitW).shot()).not.toBe(run(t, "square", {}, kitD).shot());
    // правка поста важнее цвета набора
    const mixed = kit.map((i) => ({ ...i, color: (i.id === "d1" ? "dark" : "white") as ExtraImage["color"] }));
    expect(run(t, "square", { decor: { d1: { color: "dark" } } }, kitW).shot()).toBe(run(t, "square", {}, mixed).shot());
  });

  it("перекраска сохраняет альфу: полутона и прозрачные места", () => {
    const px = (c: any, x: number, y: number) => Array.from(c.getContext("2d").getImageData(x, y, 1, 1).data) as number[];
    const ex = (color?: ExtraImage["color"]): ExtraImage[] => [{ id: "e1", assetId: "soft", x: 0.5, y: 0.5, size: 0.5, color }];
    const none = run(t, "square", { extras: ex() });
    const dark = run(t, "square", { extras: ex("dark") });
    const white = run(t, "square", { extras: ex("white") });
    expect(dark.shot()).not.toBe(none.shot());
    expect(white.shot()).not.toBe(none.shot());
    expect(white.shot()).not.toBe(dark.shot());
    // полупрозрачная часть фигуры (внутренний квадрат ~405–675 px): ищем пиксель, где цвета разошлись,
    // и проверяем, что белая перекраска — смесь с подложкой, а не сплошная заливка
    let wp: number[] | null = null;
    let dp: number[] | null = null;
    outer: for (let y = 420; y < 660; y += 20) {
      for (let x = 420; x < 660; x += 20) {
        const a = px(white.canvas, x, y);
        const b = px(dark.canvas, x, y);
        if (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]) {
          wp = a;
          dp = b;
          break outer;
        }
      }
    }
    expect(wp, "не нашли пиксель, где перекраска отличается").not.toBeNull();
    // смесь с подложкой: ни один канал не доходит до чистого цвета заливки
    expect(Math.max(wp![0], wp![1], wp![2])).toBeLessThan(255);
    expect(wp![1]).toBeGreaterThan(dp![1]);
    // прозрачный угол фигуры остаётся фоном: совпадает с рендером без картинки (size 0.5 → фигура с 270 по 810 px, её левый верхний угол)
    const base = run(t, "square", {});
    expect(px(white.canvas, 271, 271)).toEqual(px(base.canvas, 271, 271));
  });
});

describe("сторис: объект касается нижнего края", () => {
  for (const t of templates) {
    it(`${t.id}: в каждой story-раскладке элемент упирается в низ холста`, () => {
      const comps = t.compositions ?? [{ id: "main", layouts: t.layouts }];
      for (const c of comps) {
        const lay = (c.layouts as Record<string, { elements: { type: string; box: { y: number; h: number }; anchor?: string; parent?: string }[] }>).tall ?? (c.layouts as any).story;
        if (!lay) continue;
        const candidates = lay.elements.filter((e) => ["object", "image", "card", "model"].includes(e.type) && !e.parent);
        const touching = candidates.filter((e) => e.box.y + e.box.h >= 0.999 || e.anchor === "bottom" || e.anchor === "bottom-left" || e.anchor === "bottom-right");
        expect(touching.length, `${t.id}/${c.id}: ${JSON.stringify(candidates.map((e) => [e.type, e.box.y + e.box.h, e.anchor]))}`).toBeGreaterThan(0);
      }
    });
  }
});
