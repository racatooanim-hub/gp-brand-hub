// Шаблоны и форматы: docs kind="template", форматы — brand-файл "formats".
import { Hono } from "hono";
import { nextFreeId, validateTemplate, TEMPLATE_ID_RE, type Template } from "@gp/core";
import { diffPaths, logChange } from "./changelog";
import { readFormatsDoc, readTemplatesAll } from "./routes-brand";
import { getDoc, putDoc, listDocs, type Env } from "./store";

type Ctx = { Bindings: Env; Variables: { user: string } };

export const templatesApi = new Hono<Ctx>();

const sortTemplates = (list: Template[]) =>
  [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title, "ru"));

export function withInterfaceFrame(t: Template): Template {
  if (t.id !== "ui-settings" || t.fields.some(f => f.id === "frame")) return t;
  const screenshot = t.fields.find(f => f.id === "screenshot" && f.type === "asset");
  if (!screenshot) return t;
  let found = false;
  for (const layouts of [t.layouts, ...(t.compositions ?? []).map(c => c.layouts)]) {
    for (const layout of Object.values(layouts)) {
      for (const el of layout?.elements ?? []) {
        if (el.type !== "image" || el.field !== screenshot.id || el.frameField) continue;
        el.frameField = "frame";
        found = true;
      }
    }
  }
  if (found) {
    if (screenshot.category === "photos") screenshot.category = "ui-photos";
    t.fields.push({ id: "frame", type: "asset", category: "3d", label: "Рамка для фото", required: false,
      hint: "Выберите 3D-рамку с розовым экраном, чтобы вставить в неё скриншот" });
  }
  return t;
}

const readTemplates = async (env: Env, all = false) =>
  sortTemplates((await readTemplatesAll(env)).filter((t) => t?.id && (all || (t.enabled !== false && !t.archived))));

const readOne = async (env: Env, id: string) => {
  const t = TEMPLATE_ID_RE.test(id) ? await getDoc<Template>(env, "template", id) : null;
  return t;
};

function describeChange(before: Template, after: Template): string {
  if (before.enabled !== false && after.enabled === false) return `Шаблон «${after.title}» скрыт из студии`;
  if (before.enabled === false && after.enabled !== false) return `Шаблон «${after.title}» показан в студии`;
  if (!before.archived && after.archived) return `Шаблон «${after.title}» отправлен в архив`;
  if (before.archived && !after.archived) return `Шаблон «${after.title}» возвращён из архива`;
  return `Шаблон «${after.title}»: ${diffPaths(before, after).join(", ")}`;
}

templatesApi.get("/templates", async (c) => c.json((await readTemplates(c.env, c.req.query("all") === "1")).map(withInterfaceFrame)));

templatesApi.get("/templates/:id", async (c) => {
  const t = await readOne(c.env, c.req.param("id"));
  return t ? c.json(withInterfaceFrame(t)) : c.json({ error: "Шаблон не найден" }, 404);
});

templatesApi.put("/templates/:id", async (c) => {
  const id = c.req.param("id");
  const before = await readOne(c.env, id);
  if (!before) return c.json({ error: "Шаблон не найден. Новый шаблон делается копией существующего." }, 404);
  const next = await c.req.json<Template>().catch(() => null);
  if (!next) return c.json({ error: "Пустое тело запроса" }, 400);
  if (next.id !== id) return c.json({ error: "id шаблона менять нельзя: сделайте копию с новым id" }, 400);
  const problems = validateTemplate(next, await readFormatsDoc(c.env));
  if (problems.length) return c.json({ error: problems[0], problems }, 400);
  if (diffPaths(before, next).length === 0) return c.json(next);
  await putDoc(c.env, "template", id, next);
  await logChange(c.env, "templates", describeChange(before, next), c.get("user"));
  return c.json(next);
});

templatesApi.post("/templates/:id/duplicate", async (c) => {
  const src = await readOne(c.env, c.req.param("id"));
  if (!src) return c.json({ error: "Шаблон не найден" }, 404);
  const b = await c.req.json<{ id?: string; title?: string }>().catch(() => ({}) as { id?: string; title?: string });
  const all = await readTemplates(c.env, true);
  const taken = all.map((t) => t.id);
  const id = b.id?.trim() || nextFreeId(src.id, taken);
  if (taken.includes(id)) return c.json({ error: `Шаблон «${id}» уже есть` }, 409);
  const copy: Template = { ...structuredClone(src), id, title: b.title?.trim() || `${src.title} (копия)`, enabled: false, archived: false, order: (src.order ?? 0) + 0.5 };
  const problems = validateTemplate(copy, await readFormatsDoc(c.env));
  if (problems.length) return c.json({ error: problems[0], problems }, 400);
  await putDoc(c.env, "template", id, copy);
  await normalizeOrder(c.env, [...all.filter((t) => t.id !== id), copy]);
  await logChange(c.env, "templates", `Создан шаблон «${copy.title}» (${id}) копией «${src.title}»`, c.get("user"));
  return c.json(await readOne(c.env, id), 201);
});

/** Переписывает order подряд 1, 2, 3… */
async function normalizeOrder(env: Env, list: Template[]): Promise<number> {
  const sorted = [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  let changed = 0;
  for (let i = 0; i < sorted.length; i++) {
    const fresh = await readOne(env, sorted[i].id);
    if (!fresh || fresh.order === i + 1) continue;
    await putDoc(env, "template", fresh.id, { ...fresh, order: i + 1 });
    changed++;
  }
  return changed;
}

templatesApi.post("/templates/order", async (c) => {
  const b = await c.req.json<{ ids?: unknown }>().catch(() => ({}) as { ids?: unknown });
  if (!Array.isArray(b.ids) || !b.ids.every((x) => typeof x === "string")) return c.json({ error: "Нужен список ids" }, 400);
  const ids = b.ids as string[];
  const all = await readTemplates(c.env, true);
  const rest = all.filter((t) => !ids.includes(t.id));
  const ordered = [...ids.map((id) => all.find((t) => t.id === id)).filter((t): t is Template => !!t), ...rest].map((t, i) => ({ ...t, order: i + 1 }));
  let changed = 0;
  for (const t of ordered) {
    const fresh = await readOne(c.env, t.id);
    if (!fresh || fresh.order === t.order) continue;
    await putDoc(c.env, "template", t.id, { ...fresh, order: t.order });
    changed++;
  }
  if (changed) await logChange(c.env, "templates", "Изменён порядок шаблонов в студии", c.get("user"));
  return c.json({ ok: true, changed });
});
