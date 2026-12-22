import { initialDates, validDate } from "./dates";
/**
 * Рендер каждого шаблона во всех его форматах на коротком, длинном и английском тексте.
 * Проверяем, что ничего не вылезает за безопасные зоны (движок возвращает overflow),
 * и сохраняем картинки в папку temp/gp-render для глазной проверки.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { checkPost, renderPost, resolveColor } from "./engine";
import { carryOverData, defaultPostData } from "./post";
import { BG_THEMES, themeAccent } from "./theme";
import { longPostData } from "./template";
import type { Issue, Lang, ListValue, PostData, RenderEnv, Template, TextValue } from "./types";
import type { BrandTokens } from "../tokens";
import type { FormatItem } from "../library";

const ROOT = path.resolve(__dirname, "../../../..");
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")) as T;

const brand = readJson<BrandTokens>("brand/brand.json");
const formats = readJson<{ items: FormatItem[] }>("formats/formats.json").items;
const templates = fs
  .readdirSync(path.join(ROOT, "templates"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => readJson<Template>(`templates/${f}`));

/** Прежние шаблоны со стеклом и эффектами (в архиве): на них проверяем стекло, зерно и перенос данных */
const legacy = templates.filter((t) => !t.solidBg);

const OUT = path.join(process.env.GP_RENDER_OUT || os.tmpdir(), "gp-render");
const env: RenderEnv = { createCanvas: (w, h) => createCanvas(w, h) };
let logos: Record<string, any> = {};
let images: Record<string, any> = {};

beforeAll(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of brand.fonts.display.files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts.display.family);
  logos = {
    primary: await loadImage(path.join(ROOT, "brand/logos/gp-logo.png")),
    conf: await loadImage(path.join(ROOT, "brand/logos/lockup.png")),
  };
  // Синтетические картинки: объект с прозрачностью, фото, фон
  const obj = createCanvas(800, 800);
  const o = obj.getContext("2d");
  o.fillStyle = "#3BE15A";
  o.beginPath();
  o.roundRect(120, 120, 560, 560, 90);
  o.fill();
  o.fillStyle = "#0E110F";
  o.fillRect(300, 300, 200, 200);
  const photo = createCanvas(900, 1100);
  const p = photo.getContext("2d");
  const pg = p.createLinearGradient(0, 0, 900, 1100);
  pg.addColorStop(0, "#8B5CF6");
  pg.addColorStop(1, "#3B82F6");
  p.fillStyle = pg;
  p.fillRect(0, 0, 900, 1100);
  p.fillStyle = "#E8D5C4";
  p.beginPath();
  p.arc(450, 440, 190, 0, 7);
  p.fill();
  p.fillRect(230, 650, 440, 450);
  const bg = createCanvas(1600, 1600);
  const b = bg.getContext("2d");
  const bgGrad = b.createLinearGradient(0, 0, 1600, 1600);
  bgGrad.addColorStop(0, "#1E9E3A");
  bgGrad.addColorStop(0.5, "#0E110F");
  bgGrad.addColorStop(1, "#3B82F6");
  b.fillStyle = bgGrad;
  b.fillRect(0, 0, 1600, 1600);
  images = { obj, photo, bg };
});

function withAssets(t: Template, data: PostData, useBg: boolean): PostData {
  const d: PostData = JSON.parse(JSON.stringify(data));
  for (const f of t.fields) {
    // Необязательный крупный объект «на фоне» не подставляем: он по замыслу лежит под текстом
    if (f.type === "asset" && f.id !== "model") d.fields[f.id] = { assetId: "obj", scale: 1, dx: 0, dy: 0 };
    if (f.type === "photo") d.fields[f.id] = { assetId: "photo", scale: 1, dx: 0, dy: 0 };
  }
  d.backgroundAssetId = useBg ? "bg" : null;
  return d;
}

const longVariant = (t: Template, base: PostData) => longPostData(t, base);

const samples: [string, (t: Template, base: PostData) => PostData][] = [
  ["short", (_t, b) => b],
  ["long", longVariant],
];

describe("рендер шаблонов", () => {
  for (const t of templates) {
    for (const fid of t.formats) {
      for (const [sampleName, make] of samples) {
        for (const lang of ["ru", "en"] as Lang[]) {
          it(`${t.id} · ${fid} · ${sampleName} · ${lang}: нет вылезания и ошибок`, () => {
            const format = formats.find((f) => f.id === fid)!;
            const data = withAssets(t, make(t, defaultPostData(t)), sampleName === "short");
            const canvas = createCanvas(format.width!, format.height!);
            const ctx = canvas.getContext("2d");
            const { issues } = renderPost(ctx, env, {
              brand,
              template: t,
              format,
              lang,
              data,
              images,
              logos,
              assets: {},
            });
            fs.writeFileSync(path.join(OUT, `${t.id}_${fid}_${sampleName}_${lang}.png`), canvas.toBuffer("image/png"));
            const errors = issues.filter((i: Issue) => i.severity === "error");
            expect(errors, JSON.stringify(errors)).toEqual([]);
            if (sampleName === "short") {
              // На обычном тексте не должно быть и предупреждений о шрифте и вылезании
              const bad = issues.filter((i) => ["overflow", "smallFont", "tooLong"].includes(i.code));
              expect(bad, JSON.stringify(bad)).toEqual([]);
            }
          });
        }
      }
    }
  }

  describe("фон и материалы фазы 4", () => {
    const combos: [string, Partial<PostData>][] = [
      ["пятна + матовое", { bgStyle: "blobs", glass: "frosted" }],
      ["пятна + рифлёное", { bgStyle: "blobs", glass: "fluted" }],
      ["лучи + рифлёное", { bgStyle: "glow", glass: "fluted" }],
      ["тёмное стекло", { glassTone: "dark" }],
      ["прозрачное стекло без зерна", { glassTone: "clear", grainOn: false }],
      ["классическое стекло", { glassStyle: "classic" }],
      ["классическое тёмное рифлёное", { glassStyle: "classic", glassTone: "dark", glass: "fluted" }],
      ["без стекла", { glassOn: false }],
      ["без эффекта", { bgStyle: "none", glassOn: false, grainOn: false }],
    ];
    for (const t of templates) {
      for (const [name, over] of combos) {
        it(`${t.id}: ${name} читается без картинок`, () => {
          const fid = t.formats[0];
          const format = formats.find((f) => f.id === fid)!;
          const data = { ...withAssets(t, defaultPostData(t), false), ...over };
          const canvas = createCanvas(format.width!, format.height!);
          const { issues } = renderPost(canvas.getContext("2d"), env, { brand, template: t, format, lang: "ru", data, images, logos, assets: {} });
          fs.writeFileSync(path.join(OUT, `mat_${t.id}_${fid}_${name.replace(/[^a-zа-я]+/gi, "-")}.png`), canvas.toBuffer("image/png"));
          // В композиции sdk-update название инструмента лежит поверх рамки-объекта; синтетический ярко-зелёный объект теста даёт на нём низкий контраст
          const bad = issues.filter((i) => ["overflow", "smallFont", "lowContrast"].includes(i.code) && !(t.id === "sdk-update" && i.code === "lowContrast" && i.field === "tool"));
          expect(bad, JSON.stringify(bad)).toEqual([]);
        });
      }
    }

    it("фон-пятна замкнут по фазе: 0 и 1 дают одну картинку", () => {
      const t = legacy[0];
      const format = formats.find((f) => f.id === t.formats[0])!;
      const shot = (phase: number) => {
        const canvas = createCanvas(360, 360);
        renderPost(canvas.getContext("2d"), env, { brand, template: t, format: { ...format, width: 360, height: 360 }, lang: "ru", data: { ...withAssets(t, defaultPostData(t), false), bgStyle: "blobs" }, images, logos, assets: {}, phase });
        return canvas.toBuffer("image/png").toString("base64");
      };
      expect(shot(0)).toBe(shot(1));
      expect(shot(0)).not.toBe(shot(0.5));
    });
  });

  describe("тоны стекла, зерно и цвета текста", () => {
    const t = legacy[0];
    const format = formats.find((f) => f.id === t.formats[0])!;
    const shot = (over: Partial<PostData>) => {
      const canvas = createCanvas(360, 360);
      renderPost(canvas.getContext("2d"), env, { brand, template: t, format: { ...format, width: 360, height: 360 }, lang: "ru", data: { ...withAssets(t, defaultPostData(t), false), ...over }, images, logos, assets: {} });
      return canvas.toBuffer("image/png").toString("base64");
    };
    it("тона, галка стекла и зерно меняют картинку", () => {
      const base = shot({});
      expect(shot({ glassTone: "dark" })).not.toBe(base);
      expect(shot({ glassTone: "light" })).not.toBe(base);
      expect(shot({ glassOn: false })).not.toBe(base);
      // по умолчанию тонкое стекло (классика)
      expect(shot({ glassStyle: "classic" })).toBe(base);
      expect(shot({ glassStyle: "slab" })).not.toBe(base);
      expect(shot({ grainOn: false })).not.toBe(base);
      expect(shot({ glassTone: "clear" })).toBe(base);
    });
    it("цвет текста по разделам и белый/чёрный акцент работают", () => {
      const field = t.fields.find((f) => f.type === "text")!.id;
      const base = shot({});
      expect(shot({ colors: { [field]: "black" } })).not.toBe(base);
      expect(shot({ colors: { [field]: "#FF00AA" } })).not.toBe(base);
      expect(shot({ colors: { [field]: "auto" } })).toBe(base);
      expect(resolveColor(brand, "accent", "white")).toBe("#FFFFFF");
      expect(resolveColor(brand, "accent", "black")).toBe("#000000");
    });
    it("карточка с fit: content не бывает полупустой и отличается от полной высоты", () => {
      const cl = templates.find((x) => x.id === "changelog")!;
      const fmt = formats.find((f) => f.id === "square")!;
      const shotT = (tpl: Template) => {
        const canvas = createCanvas(fmt.width!, fmt.height!);
        const { issues } = renderPost(canvas.getContext("2d"), env, { brand, template: tpl, format: fmt, lang: "ru", data: withAssets(tpl, defaultPostData(tpl), false), images, logos, assets: {} });
        expect(issues.filter((i) => i.code === "overflow")).toEqual([]);
        return canvas.toBuffer("image/png").toString("base64");
      };
      const full = structuredClone(cl);
      for (const lay of Object.values(full.layouts)) for (const e of lay!.elements) if (e.type === "card") delete e.fit;
      expect(cl.layouts.square!.elements.some((e) => e.type === "card" && e.fit === "content")).toBe(true);
      expect(shotT(cl)).not.toBe(shotT(full));
    });
    it("перенос данных между шаблонами сохраняет материалы", () => {
      const d = { ...defaultPostData(legacy[0]), glassOn: false, glassTone: "dark" as const, glassStyle: "classic" as const, grainOn: false };
      const next = carryOverData(d, legacy[0], legacy[1]);
      expect([next.glassOn, next.glassTone, next.glassStyle, next.grainOn]).toEqual([false, "dark", "classic", false]);
    });
  });

  describe("логотип и зеркальная раскладка", () => {
    const t = templates.find((x) => x.id === "feature")!;
    const shot = (fid: string, over: Partial<PostData>) => {
      const f = formats.find((x) => x.id === fid)!;
      const canvas = createCanvas(360, Math.round((360 * (f.height ?? 1)) / (f.width ?? 1)));
      renderPost(canvas.getContext("2d"), env, { brand, template: t, format: { ...f, width: canvas.width, height: canvas.height }, lang: "ru", data: { ...withAssets(t, defaultPostData(t), false), ...over }, images, logos, assets: {} });
      return canvas.toBuffer("image/png").toString("base64");
    };
    it("логотип можно выключить", () => {
      expect(shot("square", { logoOn: false })).not.toBe(shot("square", {}));
      expect(shot("square", { logoOn: true })).toBe(shot("square", {}));
    });
    it("зеркало меняет широкий формат и шапку письма, но не квадрат", () => {
      // по умолчанию объект справа: незаданное зеркало равно true
      expect(shot("wide", { mirror: true })).toBe(shot("wide", {}));
      expect(shot("wide", { mirror: false })).not.toBe(shot("wide", {}));
      expect(shot("email", { mirror: false })).not.toBe(shot("email", {}));
      expect(shot("square", { mirror: false })).toBe(shot("square", {}));
    });
    it("зеркало без mirrorable в шаблоне не действует", () => {
      const other = legacy.find((x) => !x.mirrorable)!;
      const f = formats.find((x) => x.id === (other.formats.includes("wide") ? "wide" : other.formats[0]))!;
      const run = (mirror: boolean) => {
        const canvas = createCanvas(360, Math.round((360 * (f.height ?? 1)) / (f.width ?? 1)));
        renderPost(canvas.getContext("2d"), env, { brand, template: other, format: { ...f, width: canvas.width, height: canvas.height }, lang: "ru", data: { ...withAssets(other, defaultPostData(other), false), mirror }, images, logos, assets: {} });
        return canvas.toBuffer("image/png").toString("base64");
      };
      expect(run(true)).toBe(run(false));
    });
    it("логотип партнёра встаёт рядом с логотипом GamePush и виден без него", () => {
      const base = shot("square", {});
      const withPartner = shot("square", { partnerLogo: "photo" });
      expect(withPartner).not.toBe(base);
      // без своего логотипа партнёр всё равно рисуется
      expect(shot("square", { partnerLogo: "photo", logoOn: false })).not.toBe(shot("square", { logoOn: false }));
      expect(shot("square", { partnerLogo: null })).toBe(base);
    });
    it("проверки находят логотип партнёра, которого нет в библиотеке", () => {
      const d = { ...defaultPostData(t), partnerLogo: "nope" };
      expect(checkPost(t, d, ["ru"], {}).some((i) => i.field === "partnerLogo" && i.code === "assetMissing")).toBe(true);
    });
    it("перенос данных сохраняет логотип и зеркало там, где оно есть", () => {
      const plain = legacy.find((x) => !x.mirrorable)!;
      const d = { ...defaultPostData(t), logoOn: false, mirror: true, partnerLogo: "p1" };
      expect(carryOverData(d, t, t).mirror).toBe(true);
      expect(carryOverData(d, t, t).partnerLogo).toBe("p1");
      const moved = carryOverData(d, t, plain);
      expect(moved.logoOn).toBe(false);
      expect(moved.mirror).toBeUndefined();
    });
    it("дрейф с картинкой-фоном: кадры отличаются, петля замкнута", () => {
      const mot = { presets: ["bgDrift"], duration: 4, loop: true };
      const at = (time: number) => {
        const canvas = createCanvas(360, 360);
        renderPost(canvas.getContext("2d"), env, { brand, template: t, format: { ...formats.find((x) => x.id === "square")!, width: 360, height: 360 }, lang: "ru", data: { ...withAssets(t, defaultPostData(t), true), motion: mot }, images, logos, assets: {}, time });
        return canvas.toBuffer("image/png").toString("base64");
      };
      expect(at(0)).toBe(at(4));
      expect(at(1.3)).not.toBe(at(0));
      expect(at(2)).not.toBe(at(1.3));
    });
  });

  describe("анимация", () => {
    const t = templates.find((x) => x.id === "numbers")!;
    const fmt = formats.find((f) => f.id === "square")!;
    const frame = (motion: PostData["motion"], time?: number, over: Partial<PostData> = {}) => {
      const canvas = createCanvas(360, 360);
      const data = { ...withAssets(t, defaultPostData(t), false), ...over, motion };
      renderPost(canvas.getContext("2d"), env, { brand, template: t, format: { ...fmt, width: 360, height: 360 }, lang: "ru", data, images, logos, assets: {}, time });
      return canvas.toBuffer("image/png").toString("base64");
    };
    const closed = { presets: ["bgDrift", "glassSweep", "flutedShift", "pulseAccent"], duration: 4, loop: true };

    it("без time пост рисуется статично, анимация не влияет на экспорт картинок", () => {
      expect(frame(closed)).toBe(frame(null));
    });
    it("кадры в разное время отличаются, а последний замыкается на первый", () => {
      const a = frame(closed, 0, { glass: "fluted" });
      expect(frame(closed, 1.3, { glass: "fluted" })).not.toBe(a);
      expect(frame(closed, closed.duration, { glass: "fluted" })).toBe(a);
    });
    it("текст появляется: в начале его нет, в середине он на месте", () => {
      const rev = { presets: ["textReveal"], duration: 4, loop: false };
      const staticFrame = frame(null);
      expect(frame(rev, 0)).not.toBe(staticFrame);
      expect(frame(rev, 2.5)).toBe(staticFrame);
    });
    it("счётчик меняет число, а в конце совпадает со статичным кадром", () => {
      const cnt = { presets: ["counter"], duration: 4, loop: false };
      expect(frame(cnt, 0.8)).not.toBe(frame(null));
      expect(frame(cnt, 3.9)).toBe(frame(null));
    });
    it("счётчик вспыхивает на посадке и успокаивается", () => {
      const cnt = { presets: ["counter"], duration: 4, loop: false };
      // посадка числа на 2.0 с: вспышка видна, к 3.4 с кадр уже обычный
      expect(frame(cnt, 2.0)).not.toBe(frame(null));
      expect(frame(cnt, 3.4)).toBe(frame(null));
    });
    it("счётчик работает при любом выравнивании", () => {
      const cnt = { presets: ["counter"], duration: 4, loop: false };
      for (const align of ["left", "center", "right"] as const) {
        expect(frame(cnt, 0.9, { align })).not.toBe(frame(null, undefined, { align }));
        expect(frame(cnt, 3.9, { align })).toBe(frame(null, undefined, { align }));
      }
    });
    it("выравнивание вправо меняет кадр", () => {
      const left = frame(null, undefined, { align: "left" });
      expect(frame(null, undefined, { align: "right" })).not.toBe(left);
      expect(frame(null, undefined, { align: "right" })).not.toBe(frame(null, undefined, { align: "center" }));
    });
    it("масштаб фона: единица равна исходному, увеличение и сдвиг меняют кадр", () => {
      const base = frame(null, undefined, { backgroundAssetId: "bg" });
      expect(frame(null, undefined, { backgroundAssetId: "bg", bgScale: 1 })).toBe(base);
      const zoomed = frame(null, undefined, { backgroundAssetId: "bg", bgScale: 2 });
      expect(zoomed).not.toBe(base);
      expect(frame(null, undefined, { backgroundAssetId: "bg", bgScale: 2, bgDx: 1 })).not.toBe(zoomed);
      // меньше единицы не бывает: края не открываются
      expect(frame(null, undefined, { backgroundAssetId: "bg", bgScale: 0.5 })).toBe(base);
    });
    it("перенос данных между шаблонами сохраняет масштаб фона", () => {
      const d = { ...defaultPostData(legacy[0]), bgScale: 1.7, bgDx: 0.4, bgDy: -0.2 };
      const next = carryOverData(d, legacy[0], legacy[1]);
      expect([next.bgScale, next.bgDx, next.bgDy]).toEqual([1.7, 0.4, -0.2]);
    });
    it("пиксельное появление собирается в обычную картинку", () => {
      const px = { presets: ["pixelIn"], duration: 4, loop: false };
      expect(frame(px, 0.3)).not.toBe(frame(null));
      expect(frame(px, 3)).toBe(frame(null));
    });
    it("пульс меняет цвет акцента и бейджи", () => {
      const pu = { presets: ["pulseAccent"], duration: 4, loop: false };
      // период пульса 4/3 с: максимум на трети периода
      expect(frame(pu, 4 / 3 / 2)).not.toBe(frame(pu, 0));
    });
  });

  it("Темы масштабируют знак и оба украшения только у выбранного формата", () => {
    const template = templates.find(t => t.id === "social-theme")!;
    const mark = createCanvas(180, 100), cap = createCanvas(100, 40), star = createCanvas(40, 40);
    const data = defaultPostData(template);
    data.fields.logoDecor = { assetId: "cap", scale: 1, dx: 0, dy: 0 };
    data.fields["logoDecor-1"] = { assetId: "star", scale: 0.7, dx: 0.6, dy: 0 };
    const widths = (id: string, scale: number) => {
      const format = formats.find(f => f.id === id)!;
      const ctx = createCanvas(format.width!, format.height!).getContext("2d");
      const result: number[] = [];
      ctx.drawImage = ((_img: unknown, _x: number, _y: number, w: number) => { result.push(w); }) as typeof ctx.drawImage;
      renderPost(ctx, env, { brand, template, format, lang: "ru", data: { ...data, profileScales: { avatar: scale } },
        images: { cap, star }, logos: { primary: mark }, assets: {} });
      return result;
    };
    const base = widths("avatar", 1);
    expect(base).toHaveLength(3);
    expect(widths("avatar", 0.5)).toEqual(base.map(w => w / 2));
    expect(widths("vk-banner", 0.5)).toEqual(widths("vk-banner", 1));
  });

  it("Темы меняют масштаб и сдвиги фона только в выбранном формате", () => {
    const template = templates.find(t => t.id === "social-theme")!;
    const bg = createCanvas(200, 200);
    const data = { ...defaultPostData(template), backgroundAssetId: "bg", bgScale: 1.5, bgDx: 0.2, bgDy: -0.5 };
    const position = (id: string, post: PostData) => {
      const format = formats.find(f => f.id === id)!;
      const ctx = createCanvas(format.width!, format.height!).getContext("2d");
      let rect: number[] = [];
      ctx.drawImage = ((img: unknown, ...args: number[]) => { if (img === bg) rect = args; }) as typeof ctx.drawImage;
      renderPost(ctx, env, { brand, template, format, lang: "ru", data: post, images: { bg }, logos: {}, assets: {} });
      return rect;
    };
    const custom = { ...data, profileBackgrounds: { "vk-banner": { bgScale: 2, bgDx: 1, bgDy: -1 } } };
    expect(position("avatar", custom)).toEqual(position("avatar", data));
    expect(position("x-banner", custom)).toEqual(position("x-banner", data));
    expect(position("vk-banner", custom)).toEqual([0, -3072, 3840, 3840]);
    expect(position("vk-banner", custom)).not.toEqual(position("vk-banner", data));
  });

  it("Темы ограничивают узор силуэтом и вырезают его только из знака", () => {
    const template = templates.find(t => t.id === "social-theme")!;
    const format = formats.find(f => f.id === "avatar")!;
    const mark = createCanvas(180, 100), flake = createCanvas(100, 100);
    const m = mark.getContext("2d");
    m.fillStyle = "#ff0000";
    m.fillRect(90, 0, 90, 100);
    const f = flake.getContext("2d");
    f.fillStyle = "#0000ff";
    f.fillRect(0, 0, 100, 100);
    function sample(logoMask: "behind" | "over" | "inside" | "cutout", opacity = 1) {
      const data = defaultPostData(template);
      data.fields.logoDecor = { assetId: "flake", scale: 1, dx: 0.23, dy: 0.48, logoMask, opacity };
      const ctx = createCanvas(540, 540).getContext("2d");
      renderPost(ctx, env, { brand, template, format, lang: "ru", data, images: { flake }, logos: { primary: mark }, assets: {}, scale: 0.5 });
      return [245, 295, 350, 50].map(x => Array.from(ctx.getImageData(x, 270, 1, 1).data));
    }
    const blue = [0, 0, 255, 255], red = [255, 0, 0, 255];
    const bg = sample("over")[3];
    expect(sample("over")).toEqual([blue, blue, red, bg]);
    expect(sample("behind")).toEqual([blue, red, red, bg]);
    expect(sample("inside")).toEqual([bg, blue, red, bg]);
    expect(sample("cutout")).toEqual([bg, bg, red, bg]);
    expect(sample("cutout", 0)).toEqual([bg, red, red, bg]);
  });

  it("Темы центрируют знак в безопасной зоне каждого формата без текста", () => {
    const template = templates.find(t => t.id === "social-theme")!;
    expect(template.fields.every(f => f.type === "asset")).toBe(true);
    const mark = createCanvas(180, 100);
    for (const id of template.formats) {
      const format = formats.find(f => f.id === id)!;
      const canvas = createCanvas(format.width!, format.height!);
      const ctx = canvas.getContext("2d");
      const draw = ctx.drawImage.bind(ctx);
      let count = 0;
      ctx.drawImage = ((img: any, x: number, y: number, w: number, h: number) => {
        if (img === mark) {
          count++;
          expect(x + w / 2).toBeCloseTo(canvas.width / 2);
          expect(y + h / 2).toBeCloseTo(canvas.height / 2);
          expect(w / h).toBeCloseTo(1.8);
          expect(x).toBeGreaterThanOrEqual(format.safe!.left);
          expect(y).toBeGreaterThanOrEqual(format.safe!.top);
        }
        draw(img, x, y, w, h);
      }) as typeof ctx.drawImage;
      renderPost(ctx, env, { brand, template, format, lang: "ru", data: { ...defaultPostData(template), logoMode: "hang", logoPos: "br" }, images: {}, logos: { primary: mark }, assets: {} });
      expect(count).toBe(1);
    }
  });

  it("шаблоны содержат раскладку для каждого заявленного формата", () => {
    for (const t of templates) {
      for (const fid of t.formats) {
        const f = formats.find((x) => x.id === fid);
        expect(f, `${t.id}: формата ${fid} нет`).toBeTruthy();
        const cls = f!.layoutClass!;
        expect(t.layouts[fid] ?? t.layouts[cls], `${t.id}: нет раскладки для ${fid}`).toBeTruthy();
      }
    }
  });

  it("проверки данных находят пустые поля и ассеты из архива", () => {
    const t = templates.find((x) => x.id === "feature")!;
    const base = defaultPostData(t);
    (base.fields.title as TextValue).en = "";
    base.backgroundAssetId = "bg1";
    const issues = checkPost(t, base, ["ru", "en"], { bg1: { name: "Фон", status: "archived" } });
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(["noEnglish", "assetMissing", "required"]));
  });

  describe("композиции шаблонов", () => {
    for (const t of templates.filter((x) => x.compositions?.length)) {
      for (const c of t.compositions!) {
        for (const fid of t.formats) {
          it(`${t.id} · ${c.id} · ${fid}: короткий текст без ошибок и вылезаний`, () => {
            const format = formats.find((f) => f.id === fid)!;
            const data = { ...withAssets(t, defaultPostData(t), false), composition: c.id };
            const canvas = createCanvas(format.width!, format.height!);
            const { issues } = renderPost(canvas.getContext("2d"), env, { brand, template: t, format, lang: "ru", data, images, logos, assets: {} });
            const bad = issues.filter((i) => i.severity === "error" || ["overflow", "smallFont", "tooLong"].includes(i.code));
            expect(bad, JSON.stringify(bad)).toEqual([]);
          });
        }
      }
    }

    it("подсветка слов в звёздочках красит их акцентом и не ломает перенос", () => {
      const t = templates.find((x) => x.id === "new-feature")!;
      const format = formats.find((f) => f.id === "square")!;
      const shot = (title: string, marker = false) => {
        const canvas = createCanvas(360, 360);
        const d = { ...defaultPostData(t) };
        if (marker) d.highlightStyles = {title: "marker"};
        d.fields = { ...d.fields, title: { ru: title, en: title } };
        renderPost(canvas.getContext("2d"), env, { brand, template: t, format: { ...format, width: 360, height: 360 }, lang: "ru", data: d, images, logos, assets: {} });
        return canvas.toBuffer("image/png").toString("base64");
      };
      const wrapped = "*Напомните игрокам забрать награду*";
      expect(shot(wrapped, true)).not.toBe(shot(wrapped));
      expect(shot(wrapped, true)).toBe(shot(wrapped, true));
      expect(shot("Без акцента", true)).toBe(shot("Без акцента"));
      expect(shot("Напомните игрокам *забрать награду*")).not.toBe(shot("Напомните игрокам забрать награду"));
    });

    it("прозрачные поля у объекта обрезаются: объект рисуется крупнее", () => {
      const t = templates.find((x) => x.id === "new-feature")!;
      const format = formats.find((f) => f.id === "square")!;
      const frame = (img: unknown) => {
        const canvas = createCanvas(360, 360);
        const d = defaultPostData(t);
        d.fields.object = { assetId: "pad", scale: 1, dx: 0, dy: 0 };
        renderPost(canvas.getContext("2d"), env, { brand, template: t, format: { ...format, width: 360, height: 360 }, lang: "ru", data: d, images: { pad: img }, logos, assets: {} });
        return canvas.getContext("2d").getImageData(180, 300, 1, 1).data[3];
      };
      const padded = createCanvas(400, 400);
      const px = padded.getContext("2d");
      px.fillStyle = "#ff0000";
      px.fillRect(150, 150, 100, 100);
      const tight = createCanvas(100, 100);
      tight.getContext("2d").fillStyle = "#ff0000";
      tight.getContext("2d").fillRect(0, 0, 100, 100);
      expect(frame(padded)).toBe(frame(tight));
    });
  });

  describe("плоский фон: чёрный, белый, зелёный", () => {
    const t = templates.find((x) => x.id === "promo-offer")!;
    const format = formats.find((f) => f.id === "square")!;
    const shot = (over: Partial<PostData>) => {
      const canvas = createCanvas(360, 360);
      const ctx = canvas.getContext("2d");
      renderPost(ctx, env, { brand, template: t, format: { ...format, width: 360, height: 360 }, lang: "ru", data: { ...defaultPostData(t), ...over }, images, logos, assets: {} });
      const px = Array.from(ctx.getImageData(2, 358, 1, 1).data.slice(0, 3));
      return { png: canvas.toBuffer("image/png").toString("base64"), px };
    };

    it("по умолчанию фон чёрный, без эффектов, стекла и зерна", () => {
      const d = defaultPostData(t);
      expect([d.bgColor, d.bgStyle, d.glassOn, d.grainOn]).toEqual(["dark", "none", false, false]);
      expect(shot({}).px).toEqual([0x16, 0x1a, 0x14]);
    });

    it("белый и зелёный фон дают свои цвета фона", () => {
      expect(shot({ bgColor: "light" }).px).toEqual([0xf5, 0xf6, 0xf1]);
      expect(shot({ bgColor: "green" }).px).toEqual([0x04, 0xbc, 0x04]);
      expect(shot({ bgColor: "light" }).png).not.toBe(shot({}).png);
    });

    it("акцент: основной зелёный бренда на чёрном и белом, белый на зелёном", () => {
      expect(themeAccent(brand, BG_THEMES.dark)).toBe(brand.colors.primary);
      expect(themeAccent(brand, BG_THEMES.light)).toBe(brand.colors.primary);
      expect(themeAccent(brand, BG_THEMES.green)).toBe("#FFFFFF");
    });

    it("без логотипа заголовок поднимается на его место", () => {
      expect(shot({ logoOn: false }).png).not.toBe(shot({}).png);
      const t2 = templates.find((x) => x.id === "events-team")!;
      for (const l of Object.values(t2.layouts)) expect(l!.elements.some((e) => e.type === "stack" && e.noLogoBox)).toBe(true);
    });

    it("фоновая картинка поверх цвета фона остаётся доступной", () => {
      expect(carryOverData({ ...defaultPostData(t), backgroundAssetId: "bg1", bgScale: 1.5 }, t, templates.find((x) => x.id === "service-notice")!).backgroundAssetId).toBe("bg1");
    });

    it("цвет фона переносится при смене шаблона", () => {
      const other = templates.find((x) => x.id === "service-notice")!;
      expect(carryOverData({ ...defaultPostData(t), bgColor: "green" }, t, other).bgColor).toBe("green");
    });
  });
});

describe("Даты в promo-offer", () => {
  const template = templates.find(t => t.id === "promo-offer")!;
  const data = defaultPostData(template);
  data.fields.value = {ru:"31 10", en:""};
  data.fields.unit = {ru:"декабря", en:""};
  const dates = initialDates(data);
  it("убирает пустую модель и переносит даты вправо только в широком формате", () => {
    for (const id of template.formats) {
      const format = formats.find(f => f.id === id)!;
      const canvas = createCanvas(format.width!,format.height!);
      const ctx = canvas.getContext("2d");
      const fillText = ctx.fillText.bind(ctx);
      const labels = new Map<string,{x:number;y:number}>();
      ctx.fillText = (text,x,y) => {
        labels.set(text,{x,y});
        fillText(text,x,y);
      };
      const render = (wideRight:boolean) => {
        labels.clear();
        const post = {...data,align:"left" as const,dates:{...dates,wideRight},fields:{...data.fields, title:{ru:"Каникулы",en:"Holiday"},model:undefined}};
        renderPost(ctx,env,{brand,template,format,lang:"ru",data:post,images:{},logos,assets:{},placeholders:true});
        expect(labels.has("Объект или модель")).toBe(false);
        return labels.get("31")!.x;
      };
      const before = render(false);
      expect(before).toBeLessThan(format.width!/2);
      if (id === "wide") {
        expect(render(true)).toBeGreaterThan(format.width!/2);
        expect(labels.get("Каникулы")!.x).toBeCloseTo(format.safe!.left);
        expect(labels.get("Каникулы")!.y).toBeLessThan(format.height!*0.25);
        expect(labels.get("января")!.y).toBeGreaterThan(format.height!*0.85);
        expect(labels.get("10")!.x).toBeGreaterThan(format.width!*0.8);
      }
      else expect(render(true)).toBe(before);
    }
  });
  it("подхватывает декабрь и переход года без изменения оффера", () => {
    expect(dates).toEqual({mode:"range", items:[{day:"31", month:12},{day:"10", month:1}]});
    expect(data.fields.value).toEqual({ru:"31 10", en:""});
    expect(validDate({day:"29", month:2})).toBe(true);
    const post = {...data, fields:{...data.fields, value:undefined}, dates};
    expect(checkPost(template, post, ["ru"], {}).some(i => i.field === "value")).toBe(false);
    expect(checkPost(template, {...post, dates:{mode:"list", items:[{day:"31",month:4}]}}, ["ru"], {}).some(i => i.field === "value")).toBe(true);
  });
  for (const id of template.formats) {
    it(id + " · диапазон и четыре даты", () => {
      const format = formats.find(f => f.id === id)!;
      const canvas = createCanvas(format.width!, format.height!);
      for (const lang of ["ru","en"] as const) {
        for (const composition of template.compositions ?? [{id:undefined}]) {
          for (const items of [dates.items, [...dates.items,{day:"7",month:9},{day:"15",month:11}]]) {
            const post: PostData = {...data, composition:composition.id, dates:{mode:items.length === 2 ? "range" : "list", items, wideRight:composition.id === "bottom"}};
            const {issues} = renderPost(canvas.getContext("2d"), env, {brand, template, format, lang, data:post, images:{}, logos, assets:{}});
            expect(issues.filter(i => i.code === "overflow")).toEqual([]);
          }
        }
      }
    });
  }
});

describe("service-notice · перенос из акций", () => {
  const service = templates.find(t => t.id === "service-notice")!;
  const promo = templates.find(t => t.id === "promo-offer")!;
  it("оставляет текст сервиса и распознаёт даты при переключении", () => {
    const data = defaultPostData(service);
    const date = {ru:"31 декабря — 10 января",en:""};
    data.fields.date = date;
    const dates = initialDates(data);
    expect(dates.items).toEqual([{day:"31",month:12},{day:"10",month:1}]);
    expect(checkPost(service,{...data,dates},["ru","en"],{}).some(i=>i.field==="date")).toBe(false);
    expect(data.fields.date).toEqual(date);
  });
  for (const id of service.formats) {
    it(id + " · одинаково рисует старые подписи и диапазоны", () => {
      const format = formats.find(f=>f.id===id)!;
      const base = defaultPostData(promo);
      base.fields.title = {ru:"Поддержка и модерация на *каникулах*",en:"Holiday support"};
      base.fields.value = {ru:"31 10",en:""};
      base.fields.unit = {ru:"декабря",en:"December"};
      const draw = (template:Template,data:PostData) => {
        const c = createCanvas(format.width!,format.height!);
        renderPost(c.getContext("2d"),env,{template,data,format,lang:"ru",brand,images:{},logos,assets:{},placeholders:true});
        return c.toBuffer("image/png");
      };
      for (const composition of ["top","bottom"]) {
        for (const dates of [undefined,{...initialDates(base),wideRight:true}]) {
          const post = {...base,composition,dates};
          const moved = carryOverData(post,promo,service);
          expect(moved).toEqual(post);
          expect(carryOverData(moved,service,promo)).toEqual(post);
          expect(draw(service,moved).equals(draw(promo,post))).toBe(true);
        }
      }
    });
  }
});
