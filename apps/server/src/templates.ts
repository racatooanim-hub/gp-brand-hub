import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { nextFreeId, validateTemplate, TEMPLATE_ID_RE, type FormatItem, type Template } from "@gp/core";
import { readFormats } from "./assets";
import { diffPaths, logChange } from "./changelog";
import { DIRS, prettyJson, readJson, writeFileAtomic } from "./config";

export const templatesApi = new Hono();

const fileOf = (id: string) => path.join(DIRS.templates, `${id}.json`);

/** Все шаблоны из папки, по порядку. all=false: только те, что видит маркетолог в студии. */
export async function readTemplates(all = false): Promise<Template[]> {
  let names: string[] = [];
  try {
    names = (await fs.promises.readdir(DIRS.templates)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const out: Template[] = [];
  for (const n of names) {
    try {
      const t = await readJson<Template>(path.join(DIRS.templates, n));
      if (!t || !t.id) continue;
      if (!all && (t.enabled === false || t.archived)) continue;
      out.push(t);
    } catch (e) {
      console.warn(`Шаблон ${n} не прочитан: ${(e as Error).message}`);
    }
  }
  return out.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title, "ru"));
}

async function readOne(id: string): Promise<Template | null> {
  if (!TEMPLATE_ID_RE.test(id)) return null;
  return readJson<Template>(fileOf(id)).catch(() => null);
}

async function writeTemplate(t: Template) {
  await writeFileAtomic(fileOf(t.id), prettyJson(t) + "\n");
}

/** Что поменялось, человеческими словами для журнала. */
function describeChange(before: Template, after: Template): string {
  if (before.enabled !== false && after.enabled === false) return `Шаблон «${after.title}» скрыт из студии`;
  if (before.enabled === false && after.enabled !== false) return `Шаблон «${after.title}» показан в студии`;
  if (!before.archived && after.archived) return `Шаблон «${after.title}» отправлен в архив`;
  if (before.archived && !after.archived) return `Шаблон «${after.title}» возвращён из архива`;
  return `Шаблон «${after.title}»: ${diffPaths(before, after).join(", ")}`;
}

templatesApi.get("/templates", async (c) => c.json(await readTemplates(c.req.query("all") === "1")));

templatesApi.get("/templates/:id", async (c) => {
  const t = await readOne(c.req.param("id"));
  return t ? c.json(t) : c.json({ error: "Шаблон не найден" }, 404);
});

templatesApi.put("/templates/:id", async (c) => {
  const id = c.req.param("id");
  const before = await readOne(id);
  if (!before) return c.json({ error: "Шаблон не найден. Новый шаблон делается копией существующего." }, 404);
  const next = await c.req.json<Template>().catch(() => null);
  if (!next) return c.json({ error: "Пустое тело запроса" }, 400);
  if (next.id !== id) return c.json({ error: "id шаблона менять нельзя: сделайте копию с новым id" }, 400);
  const formats: FormatItem[] = await readFormats();
  const problems = validateTemplate(next, formats);
  if (problems.length) return c.json({ error: problems[0], problems }, 400);
  if (diffPaths(before, next).length === 0) return c.json(next);
  await writeTemplate(next);
  await logChange("templates", describeChange(before, next));
  return c.json(next);
});

/** Копия шаблона: новый id, в студии скрыта, пока дизайнер её не включит. */
templatesApi.post("/templates/:id/duplicate", async (c) => {
  const src = await readOne(c.req.param("id"));
  if (!src) return c.json({ error: "Шаблон не найден" }, 404);
  const b = await c.req.json<{ id?: string; title?: string }>().catch(() => ({}) as { id?: string; title?: string });
  const all = await readTemplates(true);
  const taken = all.map((t) => t.id);
  const id = b.id?.trim() || nextFreeId(src.id, taken);
  if (taken.includes(id)) return c.json({ error: `Шаблон «${id}» уже есть` }, 409);
  const copy: Template = { ...structuredClone(src), id, title: b.title?.trim() || `${src.title} (копия)`, enabled: false, archived: false, order: (src.order ?? 0) + 0.5 };
  const problems = validateTemplate(copy, await readFormats());
  if (problems.length) return c.json({ error: problems[0], problems }, 400);
  await writeTemplate(copy);
  await normalizeOrder([...all.filter((t) => t.id !== id), copy]);
  await logChange("templates", `Создан шаблон «${copy.title}» (${id}) копией «${src.title}»`);
  return c.json(await readOne(id), 201);
});

/** Переписывает order подряд 1, 2, 3… Файлы трогаем только там, где порядок изменился. */
async function normalizeOrder(list: Template[]): Promise<number> {
  const sorted = [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  let changed = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].order === i + 1) continue;
    const fresh = await readOne(sorted[i].id);
    if (!fresh) continue;
    await writeTemplate({ ...fresh, order: i + 1 });
    changed++;
  }
  return changed;
}

templatesApi.post("/templates/order", async (c) => {
  const b = await c.req.json<{ ids?: unknown }>().catch(() => ({}) as { ids?: unknown });
  if (!Array.isArray(b.ids) || !b.ids.every((x) => typeof x === "string")) return c.json({ error: "Нужен список ids" }, 400);
  const ids = b.ids as string[];
  const all = await readTemplates(true);
  // Шаблоны, которых нет в списке (например, архив), идут в конце в прежнем порядке
  const rest = all.filter((t) => !ids.includes(t.id));
  const ordered = [...ids.map((id) => all.find((t) => t.id === id)).filter((t): t is Template => !!t), ...rest].map((t, i) => ({ ...t, order: i + 1 }));
  let changed = 0;
  for (const t of ordered) {
    const fresh = await readOne(t.id);
    if (!fresh || fresh.order === t.order) continue;
    await writeTemplate({ ...fresh, order: t.order });
    changed++;
  }
  if (changed) await logChange("templates", "Изменён порядок шаблонов в студии");
  return c.json({ ok: true, changed });
});
