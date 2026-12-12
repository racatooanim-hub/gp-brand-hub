import { Hono } from "hono";
import { logChange } from "./changelog";
import { generations } from "./db";
import { PROVIDERS, GenError } from "./gen/providers";
import { removeBgFromAsset, startGeneration, usage } from "./gen/service";
import { getPrompt, listPrompts, listVersions, readCore, readSettings, removePrompt, saveCore, savePrompt, saveSettings, setVersionImage, setVersionMeta, validatePrompt } from "./gen/store";

export const generate = new Hono();

const slug = (s: string) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(s);

// ── Промпты и стилевое ядро ───────────────────────────────────────────────────
generate.get("/prompts", async (c) => c.json({ core: await readCore(), items: await listPrompts() }));

generate.put("/prompts/core", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const next = await saveCore(body);
    await logChange("prompts", `Стилевое ядро обновлено (версия ${next.version})`);
    return c.json(next);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

generate.put("/prompts/:id", async (c) => {
  const id = c.req.param("id");
  if (!slug(id)) return c.json({ error: "Идентификатор: латиница, цифры и дефис" }, 400);
  const body = await c.req.json().catch(() => ({}));
  const err = validatePrompt(body);
  if (err) return c.json({ error: err }, 400);
  const next = await savePrompt(id, body);
  await logChange("prompts", `Промпт «${next.title}» сохранён (версия ${next.version})`);
  return c.json(next);
});

generate.delete("/prompts/:id", async (c) => {
  const p = await getPrompt(c.req.param("id"));
  if (!p || !(await removePrompt(p.id))) return c.json({ error: "Промпт не найден" }, 404);
  await logChange("prompts", `Промпт «${p.title}» удалён (копия в prompts/.history)`);
  return c.json({ ok: true });
});

generate.get("/prompts/:id/versions", async (c) => c.json(await listVersions(c.req.param("id"))));

generate.put("/prompts/:id/versions/:version/image", async (c) => {
  const id = c.req.param("id");
  const version = Number(c.req.param("version"));
  const body = await c.req.json().catch(() => ({}));
  const image = typeof body.image === "string" && /^[a-z0-9][a-z0-9-]*$/i.test(body.image) ? body.image : null;
  if (!Number.isInteger(version) || !(await setVersionImage(id, version, image))) return c.json({ error: "Версия не найдена" }, 404);
  await logChange("prompts", `${id === "core" ? "Стилевое ядро" : `Промпт ${id}`}, версия ${version}: ${image ? "прикреплена картинка" : "картинка убрана"}`);
  return c.json({ ok: true });
});

generate.put("/prompts/:id/versions/:version/meta", async (c) => {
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

// ── Провайдеры, лимиты, настройки ─────────────────────────────────────────────
generate.get("/generate/providers", async (c) =>
  c.json({ providers: Object.values(PROVIDERS).map((p) => p.info()), settings: await readSettings(), usage: await usage() }),
);

generate.get("/settings/generation", async (c) => c.json(await readSettings()));
generate.put("/settings/generation", async (c) => {
  const next = await saveSettings(await c.req.json().catch(() => ({})));
  await logChange("settings", "Настройки генерации изменены");
  return c.json(next);
});

// ── Генерация ─────────────────────────────────────────────────────────────────
generate.post("/generate", async (c) => {
  const b: any = await c.req.json().catch(() => ({}));
  try {
    const { generation } = await startGeneration({
      provider: String(b.provider ?? ""),
      promptId: String(b.promptId ?? ""),
      subject: String(b.subject ?? "").slice(0, 1500),
      formatIds: Array.isArray(b.formatIds) ? b.formatIds.map(String) : [],
      mode: b.mode === "final" ? "final" : "draft",
      n: Number(b.n) || 1,
      refAssetIds: Array.isArray(b.refAssetIds) ? b.refAssetIds.map(String) : [],
      author: String(b.author ?? ""),
      translate: b.translate !== false,
    });
    return c.json(generation, 202);
  } catch (e) {
    const status = e instanceof GenError && /лимит|бюджет/i.test(e.message) ? 429 : 400;
    return c.json({ error: (e as Error).message }, status);
  }
});

generate.get("/generations", (c) => c.json(generations.list(Number(c.req.query("limit")) || 100)));
generate.get("/generations/:id", (c) => {
  const g = generations.get(c.req.param("id"));
  return g ? c.json(g) : c.json({ error: "Запись не найдена" }, 404);
});

// ── Удаление фона у ассета ────────────────────────────────────────────────────
generate.post("/assets/:id/remove-bg", async (c) => {
  try {
    const id = await removeBgFromAsset(c.req.param("id"));
    await logChange("assets", `Убран фон у ${c.req.param("id")}, новый ассет ${id}`);
    return c.json({ id });
  } catch (e) {
    return c.json({ error: (e as Error).message }, e instanceof GenError ? 404 : 500);
  }
});

