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
import type { DecorItem, Issue, LogoPos, PostData, RenderEnv, Template } from "./types";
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
  images = { obj };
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
          expect(badCodes(issues), JSON.stringify(issues)).toEqual([]);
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
