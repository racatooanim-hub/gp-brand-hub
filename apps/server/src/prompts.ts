import { Hono } from "hono";
import { logChange } from "./changelog";
import { getPrompt, listPrompts, listVersions, readCore, removePrompt, saveCore, savePrompt, setVersionImage, setVersionMeta, validatePrompt } from "./gen/store";

export const prompts = new Hono();

const slug = (s: string) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(s);

// ── Промпты и стилевое ядро ───────────────────────────────────────────────────
prompts.get("/prompts", async (c) => c.json({ core: await readCore(), items: await listPrompts() }));

prompts.put("/prompts/core", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const next = await saveCore(body);
    await logChange("prompts", `Стилевое ядро обновлено (версия ${next.version})`);
    return c.json(next);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

prompts.put("/prompts/:id", async (c) => {
  const id = c.req.param("id");
  if (!slug(id)) return c.json({ error: "Идентификатор: латиница, цифры и дефис" }, 400);
  const body = await c.req.json().catch(() => ({}));
  const err = validatePrompt(body);
  if (err) return c.json({ error: err }, 400);
  const next = await savePrompt(id, body);
  await logChange("prompts", `Промпт «${next.title}» сохранён (версия ${next.version})`);
  return c.json(next);
});

prompts.delete("/prompts/:id", async (c) => {
  const p = await getPrompt(c.req.param("id"));
  if (!p || !(await removePrompt(p.id))) return c.json({ error: "Промпт не найден" }, 404);
  await logChange("prompts", `Промпт «${p.title}» удалён (копия в prompts/.history)`);
  return c.json({ ok: true });
});

prompts.get("/prompts/:id/versions", async (c) => c.json(await listVersions(c.req.param("id"))));

prompts.put("/prompts/:id/versions/:version/image", async (c) => {
  const id = c.req.param("id");
  const version = Number(c.req.param("version"));
  const body = await c.req.json().catch(() => ({}));
  const image = typeof body.image === "string" && /^[a-z0-9][a-z0-9-]*$/i.test(body.image) ? body.image : null;
  if (!Number.isInteger(version) || !(await setVersionImage(id, version, image))) return c.json({ error: "Версия не найдена" }, 404);
  await logChange("prompts", `${id === "core" ? "Стилевое ядро" : `Промпт ${id}`}, версия ${version}: ${image ? "прикреплена картинка" : "картинка убрана"}`);
  return c.json({ ok: true });
});

prompts.put("/prompts/:id/versions/:version/meta", async (c) => {
  const id = c.req.param("id");
  const version = Number(c.req.param("version"));
  const body = await c.req.json().catch(() => ({}));
  const patch: { name?: string | null; rating?: number | null } = {};
  if ("name" in body) patch.name = typeof body.name === "string" ? body.name : null;
  if ("rating" in body) patch.rating = typeof body.rating === "number" ? body.rating : null;
  if (!Number.isInteger(version) || !(await setVersionMeta(id, version, patch))) return c.json({ error: "Версия не найдена" }, 404);
  await logChange("prompts", `${id === "core" ? "Стилевое ядро" : `Промпт ${id}`}, версия ${version}: ${"name" in patch ? `название «${patch.name ?? ""}»` : `оценка ${patch.rating ?? "снята"}`}`);
  return c.json({ ok: true });
});
