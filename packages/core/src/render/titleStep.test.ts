// Кегль заголовка: на ступень типошкалы меньше или больше стандартного
import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { renderPost } from "./engine";
import { defaultPostData } from "./post";
import type { RenderEnv, Template } from "./types";
import type { BrandTokens } from "../tokens";
import type { FormatItem } from "../library";

const ROOT = path.resolve(__dirname, "../../../..");
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")) as T;

const brand = readJson<BrandTokens>("brand/brand.json");
const formats = readJson<{ items: FormatItem[] }>("formats/formats.json").items;
const env: RenderEnv = { createCanvas: (w, h) => createCanvas(w, h) };

beforeAll(() => {
  for (const f of brand.fonts.display.files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts.display.family);
});

function sizes(template: Template, formatId: string, titleStep?: -1 | 1) {
  const data = defaultPostData(template);
  data.fields.title = { ru: "Поддержка каникулы", en: "Support" };
  data.titleStep = titleStep;
  const format = formats.find((f) => f.id === formatId)!;
  const ctx = createCanvas(format.width!, format.height!).getContext("2d");
  const fill = ctx.fillText.bind(ctx);
  const title: number[] = [], other: string[] = [];
  ctx.fillText = ((text: string, x: number, y: number) => {
    const px = parseFloat(/([\d.]+)px/.exec(ctx.font)![1]);
    if (/Поддерж|каникул/.test(text)) title.push(px);
    else other.push(text + " " + px.toFixed(1));
    fill(text, x, y);
  }) as typeof ctx.fillText;
  renderPost(ctx, env, { brand, template, format, lang: "ru", data, images: {}, logos: {}, assets: {} });
  return { title: title[title.length - 1], other };
}

describe("кегль заголовка", () => {
  const ids = fs.readdirSync(path.join(ROOT, "templates")).map((f) => readJson<Template & { archived?: boolean; enabled?: boolean }>("templates/" + f))
    .filter((t) => !t.archived && t.enabled !== false && t.fields.some((f) => f.id === "title"));

  it.each(ids.map((t) => [t.id, t] as const))("%s: меньше уменьшает только заголовок, больше не уменьшает", { timeout: 60000 }, (_id, t) => {
    for (const formatId of t.formats.filter((f) => ["square", "portrait", "story", "wide"].includes(f))) {
      const base = sizes(t, formatId);
      if (!base.title) continue;
      const small = sizes(t, formatId, -1), big = sizes(t, formatId, 1);
      console.log(t.id, formatId, small.title.toFixed(0), base.title.toFixed(0), big.title.toFixed(0));
      expect(small.title).toBeLessThan(base.title * 0.85);
      expect(small.other).toEqual(base.other);
      expect(big.title).toBeGreaterThanOrEqual(base.title - 0.01);
    }
  });
});
