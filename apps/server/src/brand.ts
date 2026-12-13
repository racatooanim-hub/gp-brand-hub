import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import sharp from "sharp";
import { DECOR_SLOTS, isHex, validateFormats } from "@gp/core";
import { readTemplates } from "./templates";
import { diffPaths, logChange } from "./changelog";
import { DIRS, ROOT, prettyJson, readJson, writeFileAtomic } from "./config";

/** Файлы бренда, которые можно читать и править через API. Всё остальное закрыто. */
const FILES = {
  tokens: { file: path.join(DIRS.brand, "brand.json"), json: true, title: "brand.json" },
  glossary: { file: path.join(DIRS.brand, "glossary.json"), json: true, title: "glossary.json" },
  voice: { file: path.join(DIRS.brand, "voice.md"), json: false, title: "voice.md" },
  formats: { file: path.join(ROOT, "formats", "formats.json"), json: true, title: "formats.json" },
  logos: { file: path.join(DIRS.brand, "logos", "logos.json"), json: true, title: "logos.json" },
  decor: { file: path.join(DIRS.brand, "decor.json"), json: true, title: "decor.json" },
  motion: { file: path.join(ROOT, "motion", "presets.json"), json: true, title: "motion/presets.json" },
} as const;

type FileKey = keyof typeof FILES;

async function readText(file: string): Promise<string> {
  try {
    return await fs.promises.readFile(file, "utf8");
  } catch {
    return "";
  }
}

/** Проверка brand.json: ловим опечатки, из-за которых сломался бы весь интерфейс. */
function validateTokens(t: any): string | null {
  if (!t || typeof t !== "object") return "brand.json должен быть объектом";
  const c = t.colors;
  if (!c) return "Нет раздела colors";
  for (const k of ["primary", "primaryDark", "bg", "surface", "surface2", "text", "textMuted"]) {
    if (!isHex(c[k])) return `colors.${k}: ожидается HEX вида #RRGGBB, получено «${c[k]}»`;
  }
  for (const k of ["bg", "surface", "text"]) {
    if (!isHex(c.light?.[k])) return `colors.light.${k}: ожидается HEX`;
  }
  for (const group of ["product", "status"]) {
    for (const [k, v] of Object.entries(c[group] ?? {})) {
      if (!isHex(v)) return `colors.${group}.${k}: ожидается HEX`;
    }
  }
  for (const k of ["display", "text", "mono"]) {
    if (!t.fonts?.[k]?.family) return `fonts.${k}.family не задан`;
  }
  for (const k of ["s", "m", "l", "xl"]) {
    if (typeof t.radius?.[k] !== "number") return `radius.${k} должен быть числом`;
  }
  if (!t.glass?.frosted?.stroke || !t.glass?.fluted) return "Нет раздела glass.frosted или glass.fluted";
  return null;
}

export const brand = new Hono();

brand.get("/", async (c) => {
  const out: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(FILES)) {
    out[key] = def.json ? await readJson(def.file).catch(() => null) : await readText(def.file);
  }
  return c.json(out);
});

brand.put("/file/:name", async (c) => {
  const key = c.req.param("name") as FileKey;
  const def = FILES[key];
  if (!def) return c.json({ error: "Неизвестный файл бренда" }, 404);
  const body = await c.req.json<{ content: unknown }>().catch(() => null);
  if (!body || body.content === undefined) return c.json({ error: "Нет поля content" }, 400);

  let text: string;
  let summary = `Изменён ${def.title}`;
  if (def.json) {
    let value: unknown = body.content;
    if (typeof value === "string") {
      try {
        value = JSON.parse(value);
      } catch (e) {
        return c.json({ error: `Невалидный JSON: ${(e as Error).message}` }, 400);
      }
    }
    if (key === "tokens") {
      const problem = validateTokens(value);
      if (problem) return c.json({ error: problem }, 400);
    }
    if (key === "decor") {
      const items = (value as { items?: any[] })?.items;
      if (!Array.isArray(items)) return c.json({ error: "В decor.json должен быть список items" }, 400);
      for (const [i, it] of items.entries()) {
        if (!it || typeof it.id !== "string" || typeof it.assetId !== "string") return c.json({ error: `Абстракция ${i + 1}: нужны id и assetId` }, 400);
        if (!DECOR_SLOTS.includes(it.slot)) return c.json({ error: `Абстракция ${i + 1}: неизвестное место «${it.slot}»` }, 400);
        if (typeof it.size !== "number" || !(it.size > 0 && it.size <= 3)) return c.json({ error: `Абстракция ${i + 1}: размер от 0 до 3 ширин холста` }, 400);
      }
    }
    if (key === "formats") {
      const problems = validateFormats(value, await readTemplates(true));
      if (problems.length) return c.json({ error: problems[0], problems }, 400);
    }
    const before = await readJson(def.file).catch(() => null);
    const changed = diffPaths(before, value);
    if (changed.length === 0) return c.json({ ok: true, unchanged: true });
    summary = `${def.title}: ${changed.join(", ")}`;
    text = prettyJson(value) + "\n";
  } else {
    text = String(body.content);
  }
  await writeFileAtomic(def.file, text);
  await logChange(key, summary);
  return c.json({ ok: true });
});

/** PNG-версия логотипа для скачивания: SVG растрируем, PNG отдаём как есть. */
brand.get("/logo/:id/png", async (c) => {
  const logos = await readJson<{ items: { id: string; file: string | null }[] }>(FILES.logos.file);
  const item = logos.items.find((i) => i.id === c.req.param("id"));
  if (!item?.file) return c.json({ error: "Файл логотипа не загружен" }, 404);
  const full = path.join(DIRS.brand, item.file);
  const out =
    path.extname(full).toLowerCase() === ".svg"
      ? await sharp(full, { density: 300 }).resize({ width: 2048, withoutEnlargement: false }).png().toBuffer()
      : await sharp(full).png().toBuffer();
  return c.body(new Uint8Array(out), 200, {
    "Content-Type": "image/png",
    "Content-Disposition": `attachment; filename="gp-logo-${item.id}.png"`,
  });
});

/** Загрузка файла для версии логотипа: кладём в brand/logos и прописываем в logos.json. */
brand.post("/logos/:id", async (c) => {
  const id = c.req.param("id");
  const form = await c.req.parseBody();
  const file = form["file"];
  if (!(file instanceof File)) return c.json({ error: "Нет файла" }, 400);
  const ext = (path.extname(file.name).slice(1) || "png").toLowerCase();
  if (!["svg", "png", "webp", "jpg", "jpeg"].includes(ext)) return c.json({ error: "Логотип: SVG, PNG, WebP или JPG" }, 400);

  const logos = await readJson<{ items: { id: string; file: string | null }[] }>(FILES.logos.file);
  const item = logos.items.find((i) => i.id === id);
  if (!item) return c.json({ error: "Нет такой версии логотипа" }, 404);

  const rel = `logos/${id}.${ext}`;
  await writeFileAtomic(path.join(DIRS.brand, rel), Buffer.from(await file.arrayBuffer()));
  item.file = rel;
  await writeFileAtomic(FILES.logos.file, prettyJson(logos) + "\n");
  await logChange("logos", `Логотип «${id}»: загружен ${file.name}`);
  return c.json({ ok: true, file: rel });
});
