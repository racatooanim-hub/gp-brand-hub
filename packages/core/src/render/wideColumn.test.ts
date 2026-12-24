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
const format = readJson<{ items: FormatItem[] }>("formats/formats.json").items.find((f) => f.id === "wide")!;
const template = readJson<Template>("templates/service-notice.json");
const env: RenderEnv = { createCanvas: (w, h) => createCanvas(w, h) };

beforeAll(() => {
  for (const f of brand.fonts.display.files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts.display.family);
});

describe("широкий формат без объекта", () => {
  it("заголовок занимает всю ширину и набирается крупно", { timeout: 30000 }, () => {
    const data = defaultPostData(template);
    data.fields.title = { ru: "Стрим GamePush Итоги 2026", en: "Stream" };
    data.fields.date = { ru: "25 декабря 19:00 мск", en: "Dec 25" };
    const ctx = createCanvas(format.width!, format.height!).getContext("2d");
    const fill = ctx.fillText.bind(ctx);
    const lines: [string, number][] = [];
    ctx.fillText = ((text: string, x: number, y: number) => {
      lines.push([text.replace(/\u00a0/g, " "), parseFloat(/([\d.]+)px/.exec(ctx.font)![1])]);
      fill(text, x, y);
    }) as typeof ctx.fillText;
    renderPost(ctx, env, { brand, template, format, lang: "ru", data, images: {}, logos: {}, assets: {} });
    const first = lines.find(([t]) => t.startsWith("Стрим"))!;
    expect(first[0]).toBe("Стрим GamePush");
    expect(first[1]).toBeGreaterThan(95);
  });
});
