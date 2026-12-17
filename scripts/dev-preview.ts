/**
 * Отладочный рендер: шаблоны × форматы × режимы логотипа в PNG.
 * TPL_FILE=путь.json подставляет шаблоны из JSON-словаря id → шаблон (например, выгрузка из облака).
 * Запуск: npx tsx scripts/dev-preview.ts <папка> [шаблоны через запятую] [форматы через запятую] [режимы inline,hang] [углы tl,tr,bl,br или def = по умолчанию режима] [композиция или all]
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { renderPost } from "../packages/core/src/render/engine";
import { defaultPostData } from "../packages/core/src/render/post";
import type { LogoMode, LogoPos, PostData, Template } from "../packages/core/src/render/types";
import type { BrandTokens } from "../packages/core/src/tokens";
import type { FormatItem } from "../packages/core/src/library";

const ROOT = path.resolve(process.cwd());
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")) as T;
const [outDir = "D:/tmp/logo_mode", tplArg = "", fmtArg = "square,story,wide", modeArg = "inline,hang", cornerArg = "def", compArg = ""] = process.argv.slice(2);

async function main() {
  const brand = readJson<BrandTokens>("brand/brand.json");
  const formats = readJson<{ items: FormatItem[] }>("formats/formats.json").items;
  const all = fs.readdirSync(path.join(ROOT, "templates")).filter((f) => f.endsWith(".json")).map((f) => readJson<Template>(`templates/${f}`));
  if (process.env.TPL_FILE) {
    const extra = JSON.parse(fs.readFileSync(process.env.TPL_FILE, "utf8")) as Record<string, Template>;
    all.splice(0, all.length, ...Object.values(extra));
  }
  const picked = tplArg ? tplArg.split(",") : ["new-feature", "events-team", "changelog-month", "promo-offer", "ui-settings", "sdk-update"];
  fs.mkdirSync(outDir, { recursive: true });
  for (const k of ["display", "text"] as const) for (const f of brand.fonts[k].files ?? []) GlobalFonts.registerFromPath(path.join(ROOT, "brand", f.file), brand.fonts[k].family);
  const logos: Record<string, any> = {};
  for (const id of ["primary", "onLight", "onGreen"]) logos[id] = await loadImage(path.join(ROOT, `brand/logos/${id}.png`));
  const obj = createCanvas(800, 800);
  const o = obj.getContext("2d");
  o.fillStyle = "#3BE15A";
  o.beginPath();
  o.roundRect(120, 120, 560, 560, 90);
  o.fill();
  o.fillStyle = "#0E110F";
  o.fillRect(300, 300, 200, 200);
  const images = { obj };
  const env = { createCanvas: (w: number, h: number) => createCanvas(w, h) };
  for (const tid of picked) {
    const t = all.find((x) => x.id === tid)!;
    for (const fid of fmtArg.split(",")) {
      const format = formats.find((f) => f.id === fid)!;
      for (const mode of modeArg.split(",") as LogoMode[]) {
        for (const corner of cornerArg.split(",") as LogoPos[]) {
         for (const comp of compArg === "all" ? (t.compositions?.map((c) => c.id) ?? [""]) : [compArg]) {
          const data: PostData = JSON.parse(JSON.stringify(defaultPostData(t)));
          for (const f of t.fields) if (f.type === "asset") data.fields[f.id] = { assetId: "obj", scale: 1, dx: 0, dy: 0 };
          data.logoMode = mode;
          if (corner !== ("def" as string)) data.logoPos = corner;
          if (comp) data.composition = comp;
          const canvas = createCanvas(format.width!, format.height!);
          const { issues } = renderPost(canvas.getContext("2d"), env as any, { brand, template: t, format, lang: "ru", data, images, logos, assets: {} });
          const name = `${tid}_${fid}_${mode}_${corner}${comp ? "_" + comp : ""}.png`;
          fs.writeFileSync(path.join(outDir, name), canvas.toBuffer("image/png"));
          const bad = issues.filter((i) => ["overflow", "smallFont", "tooLong", "error"].includes(i.code) || i.severity === "error");
          if (bad.length) console.log(name, JSON.stringify(bad));
         }
        }
      }
    }
  }
  console.log("done");
}
void main();
