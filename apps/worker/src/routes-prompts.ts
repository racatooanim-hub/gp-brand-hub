// Промпты: docs kind="prompt" (текущие версии), kind="phist" (история, id "<promptId>@<version>").
// Логика версий — как gen/store.ts на Node-сервере.
import { Hono } from "hono";
import { ASSET_CATEGORIES, type PromptCore, type PromptDef } from "@gp/core";
import { logChange } from "./changelog";
import { getDoc, putDoc, delDoc, listDocs, type Env } from "./store";

type Ctx = { Bindings: Env; Variables: { user: string } };

export const prompts = new Hono<Ctx>();

const MODEL_IDS = ["openai", "gemini", "demo"];
const slug = (s: string) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(s);
const readCore = (env: Env) => getDoc<PromptCore>(env, "prompt", "core");
const getPrompt = (env: Env, id: string) => (/^[a-z0-9][a-z0-9-]*$/.test(id) ? getDoc<PromptDef>(env, "prompt", id) : Promise.resolve(null));

function validatePrompt(p: any): string | null {
  if (!p || typeof p !== "object") return "Промпт должен быть объектом";
  if (typeof p.title !== "string" || !p.title.trim()) return "Укажите название";
  if (typeof p.text !== "string" || !p.text.trim()) return "Текст промпта пустой";
  if (!ASSET_CATEGORIES.some((c) => c.id === p.purpose)) return "Неизвестное назначение (категория библиотеки)";
  if (!Array.isArray(p.models) || p.models.some((m: unknown) => !MODEL_IDS.includes(String(m)))) return "Неизвестная модель в списке";
  return null;
}

async function archive(env: Env, id: string, data: unknown, version: number | string) {
  await putDoc(env, "phist", `${id}@${version}`, data);
}

async function savePrompt(env: Env, id: string, input: any): Promise<PromptDef> {
  const prev = await getPrompt(env, id);
  const next: PromptDef = {
    id,
    title: String(input.title).trim(),
    purpose: input.purpose,
    models: input.models,
    transparent: !!input.transparent,
    text: String(input.text).trim(),
    defaultSubject: String(input.defaultSubject ?? "").trim(),
    notes: String(input.notes ?? ""),
    rating: prev?.rating ?? null,
    versionName: prev?.versionName ?? null,
    version: prev?.version ?? 1,
    updatedAt: new Date().toISOString(),
  };
  const contentKeys = ["title", "purpose", "text", "defaultSubject", "transparent"] as const;
  const changed = !prev || contentKeys.some((k) => JSON.stringify((prev as any)[k] ?? "") !== JSON.stringify((next as any)[k] ?? "")) || JSON.stringify(prev.models) !== JSON.stringify(next.models);
  if (prev && changed) {
    await archive(env, id, prev, prev.version);
    next.version = prev.version + 1;
    next.rating = null;
    next.versionName = null;
  } else if (prev?.image) {
    next.image = prev.image;
  }
  await putDoc(env, "prompt", id, next);
  return next;
}

async function saveCore(env: Env, input: any): Promise<PromptCore> {
  const prev = await readCore(env);
  if (!prev) throw new Error("Стилевое ядро не найдено в данных");
  const hints = typeof input.formatHints === "object" && input.formatHints ? input.formatHints : prev.formatHints;
  const next: PromptCore = {
    ...prev,
    text: String(input.text ?? prev.text).trim(),
    negative: String(input.negative ?? prev.negative).trim(),
    adapt: String(input.adapt ?? prev.adapt).trim(),
    refs: String(input.refs ?? prev.refs).trim(),
    formatHints: Object.fromEntries(Object.entries(hints).map(([k, v]) => [k, String(v)])),
    version: prev.version,
  };
  if (!next.text) throw new Error("Текст стилевого ядра пустой");
  const content = (x: PromptCore) => JSON.stringify({ ...x, version: 0, image: null, updatedAt: null });
  if (content(prev) !== content(next)) {
    await archive(env, "core", prev, prev.version);
    next.version = prev.version + 1;
    next.image = null;
    next.rating = null;
    next.versionName = null;
    next.updatedAt = new Date().toISOString();
    await putDoc(env, "prompt", "core", next);
  }
  return next;
}

interface VersionInfo {
  version: number;
  updatedAt?: string;
  text: string;
  title?: string;
  negative?: string;
  image?: string | null;
  name?: string | null;
  rating?: number | null;
}

const pick = (v: any, version: number): VersionInfo => ({
  version,
  updatedAt: v.updatedAt,
  text: v.text,
  title: v.title,
  negative: v.negative,
  image: v.image ?? null,
  name: v.versionName ?? null,
  rating: v.rating ?? null,
});

async function listVersions(env: Env, id: string): Promise<VersionInfo[]> {
  const out: VersionInfo[] = [];
  const current = id === "core" ? await readCore(env).catch(() => null) : await getPrompt(env, id);
  if (current) out.push(pick(current, (current as any).version));
  // phist хранит полные версии; отбираем по id-префиксу
  const { results } = await env.DB.prepare("SELECT id, data FROM docs WHERE kind = 'phist' AND id LIKE ?").bind(`${id}@%`).all<{ id: string; data: string }>();
  for (const r of results ?? []) {
    const m = r.id.match(/^(.+)@(\d+)$/);
    if (!m) continue;
    out.push(pick(JSON.parse(r.data), Number(m[2])));
  }
  return out.sort((a, b) => b.version - a.version);
}

/** Документ версии: текущий в kind="prompt" или слепок в phist. */
async function versionDoc(env: Env, id: string, version: number): Promise<{ kind: "prompt" | "phist"; key: string; data: any } | null> {
  const current = await getDoc<any>(env, "prompt", id);
  if (current?.version === version) return { kind: "prompt", key: id, data: current };
  const hist = await getDoc<any>(env, "phist", `${id}@${version}`);
  return hist ? { kind: "phist", key: `${id}@${version}`, data: hist } : null;
}

// ── Роуты ─────────────────────────────────────────────────────────────────────
prompts.get("/prompts", async (c) => {
  const core = await readCore(c.env);
  const items = (await listDocs<PromptDef>(c.env, "prompt")).filter((p) => p?.id && p.id !== "core" && p.id !== "translate").sort((a, b) => a.title.localeCompare(b.title, "ru"));
  return c.json({ core, items });
});

prompts.put("/prompts/core", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const next = await saveCore(c.env, body);
    await logChange(c.env, "prompts", `Стилевое ядро обновлено (версия ${next.version})`, c.get("user"));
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
  const next = await savePrompt(c.env, id, body);
  await logChange(c.env, "prompts", `Промпт «${next.title}» сохранён (версия ${next.version})`, c.get("user"));
  return c.json(next);
});

prompts.delete("/prompts/:id", async (c) => {
  const p = await getPrompt(c.env, c.req.param("id"));
  if (!p) return c.json({ error: "Промпт не найден" }, 404);
  await archive(c.env, p.id, p, `deleted-${Date.now()}`);
  await delDoc(c.env, "prompt", p.id);
  await logChange(c.env, "prompts", `Промпт «${p.title}» удалён`, c.get("user"));
  return c.json({ ok: true });
});

prompts.get("/prompts/:id/versions", async (c) => c.json(await listVersions(c.env, c.req.param("id"))));

prompts.put("/prompts/:id/versions/:version/image", async (c) => {
  const id = c.req.param("id");
  const version = Number(c.req.param("version"));
  const body = await c.req.json().catch(() => ({}));
  const image = typeof body.image === "string" && /^[a-z0-9][a-z0-9-]*$/i.test(body.image) ? body.image : null;
  if (!Number.isInteger(version)) return c.json({ error: "Версия не найдена" }, 404);
  const doc = await versionDoc(c.env, id, version);
  if (!doc) return c.json({ error: "Версия не найдена" }, 404);
  doc.data.image = image;
  await putDoc(c.env, doc.kind, doc.key, doc.data);
  await logChange(c.env, "prompts", `${id === "core" ? "Стилевое ядро" : `Промпт ${id}`}, версия ${version}: ${image ? "прикреплена картинка" : "картинка убрана"}`, c.get("user"));
  return c.json({ ok: true });
});

prompts.put("/prompts/:id/versions/:version/meta", async (c) => {
  const id = c.req.param("id");
  const version = Number(c.req.param("version"));
  const body = await c.req.json().catch(() => ({}));
  if (!Number.isInteger(version)) return c.json({ error: "Версия не найдена" }, 404);
  const doc = await versionDoc(c.env, id, version);
  if (!doc) return c.json({ error: "Версия не найдена" }, 404);
  if ("name" in body) doc.data.versionName = (typeof body.name === "string" ? body.name : "").trim().slice(0, 60) || null;
  if ("rating" in body) doc.data.rating = typeof body.rating === "number" && body.rating > 0 ? Math.min(5, Math.round(body.rating)) : null;
  await putDoc(c.env, doc.kind, doc.key, doc.data);
  await logChange(c.env, "prompts", `${id === "core" ? "Стилевое ядро" : `Промпт ${id}`}, версия ${version}: ${"name" in body ? `название «${doc.data.versionName ?? ""}»` : `оценка ${doc.data.rating ?? "снята"}`}`, c.get("user"));
  return c.json({ ok: true });
});
