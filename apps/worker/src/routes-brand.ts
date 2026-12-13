// Файлы бренда: docs kind="brand". Правки через PUT /api/brand/file/:name с теми же проверками, что на Node-сервере.
import { Hono } from "hono";
import { DECOR_SLOTS, isHex, validateFormats, type FormatItem, type Template } from "@gp/core";
import { diffPaths, logChange } from "./changelog";
import { MIME, safeRel } from "./files";
import { fileStore, getDoc, putDoc, listDocs, type Env } from "./store";

const BRAND_FILES = {
  tokens: { json: true, title: "brand.json" },
  glossary: { json: true, title: "glossary.json" },
  voice: { json: false, title: "voice.md" },
  formats: { json: true, title: "formats.json" },
  logos: { json: true, title: "logos.json" },
  decor: { json: true, title: "decor.json" },
  motion: { json: true, title: "motion/presets.json" },
} as const;

type FileKey = keyof typeof BRAND_FILES;

type Ctx = { Bindings: Env; Variables: { user: string } };

export const brand = new Hono<Ctx>();

export const readBrandFile = <T>(env: Env, key: FileKey) => getDoc<T>(env, "brand", key);
export const readTemplatesAll = (env: Env) => listDocs<Template>(env, "template");
export const readFormatsDoc = async (env: Env): Promise<FormatItem[]> => ((await readBrandFile<{ items: FormatItem[] }>(env, "formats"))?.items ?? []);

/** Проверка brand.json (та же, что на Node-сервере). */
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

brand.get("/", async (c) => {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(BRAND_FILES) as FileKey[]) out[key] = await readBrandFile(c.env, key);
  return c.json(out);
});

brand.put("/file/:name", async (c) => {
  const key = c.req.param("name") as FileKey;
  const def = BRAND_FILES[key];
  if (!def) return c.json({ error: "Неизвестный файл бренда" }, 404);
  const body = await c.req.json<{ content: unknown }>().catch(() => null);
  if (!body || body.content === undefined) return c.json({ error: "Нет поля content" }, 400);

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
      const problems = validateFormats(value as any, await readTemplatesAll(c.env));
      if (problems.length) return c.json({ error: problems[0], problems }, 400);
    }
    const before = await readBrandFile(c.env, key);
    const changed = diffPaths(before, value);
    if (changed.length === 0) return c.json({ ok: true, unchanged: true });
    summary = `${def.title}: ${changed.join(", ")}`;
    await putDoc(c.env, "brand", key, value);
  } else {
    await putDoc(c.env, "brand", key, String(body.content));
  }
  await logChange(c.env, key, summary, c.get("user"));
  return c.json({ ok: true });
});

/** PNG логотипа для скачивания. Sharp в воркере нет: для сборки PNG уже лежат в seed/files/logo-png,
 *  загруженный растровый файл отдаём как есть, SVG — как SVG с заголовком-подсказкой. */
brand.get("/logo/:id/png", async (c) => {
  const logos = await readBrandFile<{ items: { id: string; file: string | null }[] }>(c.env, "logos");
  const item = logos?.items.find((i) => i.id === c.req.param("id"));
  if (!item?.file) return c.json({ error: "Файл логотипа не загружен" }, 404);

  const preRendered = await c.env.ASSETS.fetch(`http://assets/seed/files/logo-png/${item.id}.png`);
  if (preRendered.ok) {
    return new Response(preRendered.body, {
      headers: { "Content-Type": "image/png", "Content-Disposition": `attachment; filename="gp-logo-${item.id}.png"` },
    });
  }
  const rel = safeRel(item.file);
  const obj = rel ? await fileStore.get(c.env, `brand/${rel}`) : null;
  const res = obj ? new Response(obj.bytes as unknown as BodyInit) : rel ? await c.env.ASSETS.fetch(`http://assets/seed/files/brand/${rel}`) : null;
  if (!res || !res.ok) return c.json({ error: "Файл логотипа не найден" }, 404);
  const e = extOf(item.file);
  return new Response(res.body, {
    headers: {
      "Content-Type": MIME[e] ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename="gp-logo-${item.id}.${e}"`,
      ...(e === "svg" ? { "X-Client-Render": "1" } : {}),
    },
  });
});
const extOf = (p: string) => p.split(".").pop()?.toLowerCase() ?? "";

/** Загрузка файла версии логотипа: в D1 brand/logos/<id>.<ext>, ссылка в logos.json. */
brand.post("/logos/:id", async (c) => {
  const id = c.req.param("id");
  const form = await c.req.parseBody();
  const file = form["file"];
  if (!(file instanceof File)) return c.json({ error: "Нет файла" }, 400);
  const e = extOf(file.name) || "png";
  if (!["svg", "png", "webp", "jpg", "jpeg"].includes(e)) return c.json({ error: "Логотип: SVG, PNG, WebP или JPG" }, 400);

  const logos = await readBrandFile<{ items: { id: string; file: string | null }[] }>(c.env, "logos");
  const item = logos?.items.find((i) => i.id === id);
  if (!item) return c.json({ error: "Нет такой версии логотипа" }, 404);

  const rel = `logos/${id}.${e}`;
  await fileStore.put(c.env, `brand/${rel}`, await file.arrayBuffer(), MIME[e] ?? "application/octet-stream");
  item.file = rel;
  await putDoc(c.env, "brand", "logos", logos);
  await logChange(c.env, "logos", `Логотип «${id}»: загружен ${file.name}`, c.get("user"));
  return c.json({ ok: true, file: rel });
});
