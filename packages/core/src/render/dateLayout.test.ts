import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { renderPost } from "./engine";
import { defaultPostData } from "./post";
import type { RenderEnv, Template, PostData } from "./types";
import type { BrandTokens } from "../tokens";
import type { FormatItem } from "../library";

const ROOT = path.resolve(__dirname, "../../../..");
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")) as T;
const brand = readJson<BrandTokens>("brand/brand.json");
const formats = readJson<{ items: FormatItem[] }>("formats/formats.json").items;
const template = readJson<Template>("templates/service-notice.json");
const env: RenderEnv = { createCanvas: (w, h) => createCanvas(w, h) };

beforeAll(() => {
  for (const f of brand.fonts.display.files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts.display.family);
});

function measure(id: string, dateLayout: PostData["dateLayout"], title = "С Новым Годом!") {
  const format = formats.find(f => f.id === id)!;
  const data = defaultPostData(template);
  data.dateLayout = dateLayout;
  data.fields.title = { ru: title, en: "" };
  data.fields.date = { ru: "*2027*", en: "" };
  data.highlightStyles = { date: "marker" };
  data.fields.model = { assetId: "model", scale: 1, dx: 0, dy: 0, front: true, place: { mode: "free", x: .5, y: .64, size: .64 } };
  const ctx = createCanvas(format.width!, format.height!).getContext("2d");
  let year = { y: 0, size: 0 }, bottom = 0;
  ctx.fillText = ((text: string, x: number, y: number) => {
    const size = parseFloat(/([\d.]+)px/.exec(ctx.font)![1]);
    if (text.includes("2027")) year = { y, size };
    else if (text.trim()) bottom = Math.max(bottom, y);
  }) as typeof ctx.fillText;
  const img = createCanvas(100, 100);
  img.getContext("2d").fillRect(0,0,100,100);
  renderPost(ctx, env, { brand, template, format, lang:"ru", data, images:{model:img}, logos:{}, assets:{} });
  return { ...year, gap: year.y - .8 * year.size - bottom };
}

describe("дата под заголовком", () => {
  it.each(["square", "portrait", "story"])("убирает пустые строки на %s", id => {
    const auto = measure(id, undefined);
    expect(auto.gap).toBeGreaterThan(12);
    expect(auto.gap).toBeLessThan(80);
    expect(auto.y).toBeLessThan(measure(id, "template").y);
    const compact = measure(id, "compact");
    expect(compact.gap).toBeLessThan(auto.gap);
    expect(compact.size).toBeLessThanOrEqual(auto.size);
  });
  it("оставляет маркер выше модели на квадрате", () => {
    const date = measure("square", "auto");
    expect(date.y + .26 * date.size).toBeLessThan(1080 * .32);
  });
  it("следует за ручным переносом строки", () => {
    const two = measure("portrait", "auto", "С Новым\nГодом!");
    expect(two.y).toBeGreaterThan(measure("portrait", "auto").y + 60);
    expect(two.gap).toBeGreaterThan(12);
    expect(two.gap).toBeLessThan(80);
  });
});
