import { withInterfaceFrame } from "./routes-templates";
import { pipeline } from "../../pipeline";
import type { PipelineTask, Template } from "@gp/core";
// Черновики и история экспорта: docs kind="draft"/"export".
// Файлы экспорта лежат в D1 exports/<id>/<имя>; ZIP собирается fflate.
import { Hono } from "hono";
import { zipSync } from "fflate";
import { logChange } from "./changelog";
import { safeRel } from "./files";
import { ownerLogin, users, type AuthEnv } from "./auth";
import { parseProfilePatch, stubProfile, type Profile, type UserDoc } from "../../accounts";
import { fileStatements, fileStore, getDoc, putDoc, delDoc, listDocs, type Env } from "./store";

type Ctx = { Bindings: Env & AuthEnv; Variables: { user: string } };

export const studio = new Hono<Ctx>();

studio.route("/pipeline", pipeline<Env>(env => ({
  template: async id => {
    const t = await getDoc<Template>(env,"template",id);
    return t && withInterfaceFrame(t);
  },
  openDraft: async (id, templateId, name, data, author) => {
    const now = new Date().toISOString();
    const draft: DraftRow = {id,templateId,name,data,author,createdAt:now,updatedAt:now};
    await env.DB.prepare("INSERT OR IGNORE INTO docs(kind,id,data,updated_at) VALUES('draft',?,?,?)")
      .bind(id,JSON.stringify(draft),Date.now()).run();
  },
  list: () => listDocs<PipelineTask>(env, "pipeline"),
  get: id => getDoc<PipelineTask>(env, "pipeline", id),
  hasActivePost: async id => {
    const draft = await getDoc<DraftRow>(env, "draft", id);
    return !!draft && !draft.archivedAt;
  },
  image: async id => (await fileStore.get(env, "pipeline/"+id+"/image"))?.bytes ?? null,
  remove: async (id, revision) => {
    const key = "pipeline/"+id+"/image";
    const match = "kind='pipeline' AND id=? AND json_extract(data,'$.revision')=?";
    const guard = " WHERE key=? AND EXISTS (SELECT 1 FROM docs WHERE "+match+")";
    const result = await env.DB.batch([
      env.DB.prepare("DELETE FROM blobs"+guard).bind(key,id,revision),
      env.DB.prepare("DELETE FROM blob_meta"+guard).bind(key,id,revision),
      env.DB.prepare("DELETE FROM docs WHERE "+match).bind(id,revision),
    ]);
    return result[2].meta.changes === 1;
  },
  save: async (task, revision, image) => {
    const data = JSON.stringify(task);
    const stmt = revision
      ? env.DB.prepare("UPDATE docs SET data=?, updated_at=? WHERE kind='pipeline' AND id=? AND json_extract(data,'$.revision')=?").bind(data, Date.now(), task.id, revision)
      : env.DB.prepare("INSERT INTO docs(kind,id,data,updated_at) VALUES('pipeline',?,?,?)").bind(task.id, data, Date.now());
    if (image && task.attachment) {
      await env.DB.batch([stmt, ...fileStatements(env, "pipeline/"+task.id+"/image", image, task.attachment.mime)]);
      return true;
    }
    return (await stmt.run()).meta.changes === 1;
  },
})));

const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const cleanName = (s: string) => s.replace(/[\\/:*?"<>|]/g, "-").slice(0, 80) || "file";

// ── Черновики ─────────────────────────────────────────────────────────────────
interface DraftRow {
  id: string;
  name: string;
  templateId: string;
  data: unknown;
  author: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
  archivedBy?: string | null;
}

const listDrafts = async (env: Env) =>
  (await listDocs<DraftRow>(env, "draft")).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

interface LikeDoc {
  login: string;
  key: string;
}

/** Старые общие лайки хранились строками без логина: считаем их лайками владельца. */
async function listLikes(env: Env & AuthEnv): Promise<LikeDoc[]> {
  const owner = ownerLogin(env);
  const seen = new Set<string>();
  const out: LikeDoc[] = [];
  for (const raw of await listDocs<string | LikeDoc>(env, "like")) {
    const like = typeof raw === "string" ? { login: owner, key: raw } : raw;
    if (!like.login || !like.key || seen.has(like.login + "|" + like.key)) continue;
    seen.add(like.login + "|" + like.key);
    out.push(like);
  }
  return out;
}

studio.get("/likes", async (c) => {
  const me = c.get("user");
  return c.json((await listLikes(c.env)).filter((l) => l.login === me).map((l) => l.key));
});

studio.get("/likes/summary", async (c) => {
  const me = c.get("user");
  const out: Record<string, string[]> = {};
  for (const l of await listLikes(c.env)) if (l.login !== me) (out[l.key] ??= []).push(l.login);
  return c.json(out);
});

studio.put("/likes/:key", async (c) => {
  const key = c.req.param("key");
  const me = c.get("user");
  const body = await c.req.json().catch(() => null);
  if (!/^(asset|draft|export):.{1,256}$/.test(key) || typeof body?.liked !== "boolean") {
    return c.json({ error: "Некорректная отметка" }, 400);
  }
  if (body.liked) await putDoc(c.env, "like", `${me}|${key}`, { login: me, key } satisfies LikeDoc);
  else {
    await delDoc(c.env, "like", `${me}|${key}`);
    if (me === ownerLogin(c.env)) await delDoc(c.env, "like", key);
  }
  return c.json({ ok: true });
});

const withDefaults = (p: Profile | null, login: string): Profile => ({ ...stubProfile(login), ...p, name: p?.name || login });

studio.get("/profiles", async (c) => {
  const byLogin = new Map<string, Profile>();
  for (const u of users(c.env)) byLogin.set(u.login, stubProfile(u.login));
  const docs = await listDocs<UserDoc>(c.env, "user");
  for (const u of docs) byLogin.set(u.login, stubProfile(u.login, u.name || u.login));
  for (const p of await listDocs<Profile>(c.env, "profile")) byLogin.set(p.login, withDefaults(p, p.login));
  for (const u of docs) if (u.title) byLogin.set(u.login, { ...byLogin.get(u.login)!, title: u.title });
  return c.json([...byLogin.values()]);
});

studio.put("/me", async (c) => {
  const me = c.get("user");
  const body: any = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "Некорректный запрос" }, 400);
  if (body.login !== undefined && body.login !== me) return c.json({ error: "Можно менять только свой профиль" }, 403);
  const patch = parseProfilePatch(body);
  if ("error" in patch) return c.json({ error: patch.error }, patch.status);
  const cur = withDefaults(await getDoc<Profile>(c.env, "profile", me), me);
  const next: Profile = {
    login: me,
    name: patch.name === undefined ? cur.name : patch.name || me,
    avatar: patch.avatar === undefined ? cur.avatar : patch.avatar,
    updatedAt: new Date().toISOString(),
  };
  await putDoc(c.env, "profile", me, next);
  const doc = await getDoc<UserDoc>(c.env, "user", me);
  if (doc && doc.name !== next.name) await putDoc(c.env, "user", me, { ...doc, name: next.name });
  if (doc?.title) next.title = doc.title;
  return c.json(next);
});

studio.get("/drafts", async (c) => c.json(await listDrafts(c.env)));

studio.get("/drafts/:id", async (c) => {
  const d = await getDoc<DraftRow>(c.env, "draft", c.req.param("id"));
  return d ? c.json(d) : c.json({ error: "Черновик не найден" }, 404);
});

studio.post("/drafts", async (c) => {
  const b: any = await c.req.json().catch(() => ({}));
  if (typeof b.templateId !== "string" || !b.templateId) return c.json({ error: "Не указан шаблон" }, 400);
  const now = new Date().toISOString();
  const d: DraftRow = { id: newId("d"), name: b.name ?? "", templateId: b.templateId, data: b.data ?? {}, author: c.get("user"), createdAt: now, updatedAt: now };
  await putDoc(c.env, "draft", d.id, d);
  return c.json(d, 201);
});

studio.put("/drafts/:id", async (c) => {
  const d = await getDoc<DraftRow>(c.env, "draft", c.req.param("id"));
  if (!d) return c.json({ error: "Черновик не найден" }, 404);
  const b = await c.req.json().catch(() => ({}));
  Object.assign(d, { name: b.name ?? d.name, templateId: b.templateId ?? d.templateId, data: b.data ?? d.data, updatedAt: new Date().toISOString() });
  await putDoc(c.env, "draft", d.id, d);
  return c.json(d);
});

studio.post("/drafts/:id/archive", async (c) => {
  const d = await getDoc<DraftRow>(c.env, "draft", c.req.param("id"));
  if (!d) return c.json({ error: "Черновик не найден" }, 404);
  d.archivedAt = new Date().toISOString();
  d.archivedBy = c.get("user");
  await putDoc(c.env, "draft", d.id, d);
  await logChange(c.env, "drafts", `Черновик «${d.name || d.templateId}» в архиве`, c.get("user"));
  return c.json(d);
});

studio.post("/drafts/:id/restore", async (c) => {
  const d = await getDoc<DraftRow>(c.env, "draft", c.req.param("id"));
  if (!d) return c.json({ error: "Черновик не найден" }, 404);
  d.archivedAt = null;
  d.archivedBy = null;
  await putDoc(c.env, "draft", d.id, d);
  await logChange(c.env, "drafts", `Черновик «${d.name || d.templateId}» возвращён из архива`, c.get("user"));
  return c.json(d);
});

studio.delete("/drafts/:id", async (c) => {
  const d = await getDoc<DraftRow>(c.env, "draft", c.req.param("id"));
  if (!d) return c.json({ error: "Черновик не найден" }, 404);
  if (!d.archivedAt) return c.json({ error: "Удалить можно только архивный черновик: сначала отправьте его в архив" }, 400);
  await delDoc(c.env, "draft", d.id);
  await logChange(c.env, "drafts", `Черновик «${d.name || d.templateId}» удалён навсегда`, c.get("user"));
  return c.json({ ok: true });
});

// ── Экспорт ───────────────────────────────────────────────────────────────────
interface ExportRow {
  id: string;
  draftId: string | null;
  name: string;
  templateId: string;
  data: unknown;
  files: { name: string; size: number; format: string; lang: string }[];
  author: string;
  createdAt: string;
}

studio.get("/exports", async (c) => {
  const limit = Number(c.req.query("limit")) || 100;
  const list = (await listDocs<ExportRow>(c.env, "export")).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, limit);
  return c.json(list);
});

studio.post("/exports", async (c) => {
  const form = await c.req.parseBody({ all: true });
  let meta: any;
  try {
    meta = JSON.parse(String(form["meta"] ?? "{}"));
  } catch {
    return c.json({ error: "Некорректные метаданные экспорта" }, 400);
  }
  if (typeof meta.templateId !== "string" || !meta.templateId) return c.json({ error: "Не указан шаблон" }, 400);
  const raw = form["files"];
  const files = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((f): f is File => f instanceof File);
  if (files.length === 0) return c.json({ error: "Нет файлов для сохранения" }, 400);

  const id = newId("e");
  const info: ExportRow["files"] = [];
  const used = new Set<string>();
  const fileMeta: Record<string, { format?: string; lang?: string }> = meta.fileMeta ?? {};
  for (const f of files) {
    let name = cleanName(f.name);
    while (used.has(name)) name = `_${name}`;
    used.add(name);
    const buf = await f.arrayBuffer();
    await fileStore.put(c.env, `exports/${id}/${name}`, buf, f.type || "application/octet-stream");
    info.push({ name, size: buf.byteLength, format: fileMeta[f.name]?.format ?? "", lang: fileMeta[f.name]?.lang ?? "" });
  }
  const row: ExportRow = {
    id,
    draftId: typeof meta.draftId === "string" ? meta.draftId : null,
    name: String(meta.name ?? ""),
    templateId: meta.templateId,
    data: meta.data ?? {},
    files: info,
    author: c.get("user"),
    createdAt: new Date().toISOString(),
  };
  await putDoc(c.env, "export", id, row);
  await logChange(c.env, "exports", `Экспорт «${row.name || row.templateId}»: ${info.length} файл(ов)`, c.get("user"));
  return c.json(row, 201);
});

studio.delete("/exports/:id", async (c) => {
  const id = c.req.param("id");
  const row = await getDoc<ExportRow>(c.env, "export", id);
  if (!row) return c.json({ error: "Экспорт не найден" }, 404);
  await fileStore.deletePrefix(c.env, `exports/${id}/`).catch(() => {});
  await delDoc(c.env, "export", id);
  await logChange(c.env, "exports", `Экспорт ${id} удалён из истории`, c.get("user"));
  return c.json({ ok: true });
});

studio.get("/exports/:id/zip", async (c) => {
  const row = await getDoc<ExportRow>(c.env, "export", c.req.param("id"));
  if (!row) return c.json({ error: "Экспорт не найден" }, 404);
  const entries: Record<string, Uint8Array> = {};
  for (const f of row.files) {
    const obj = await fileStore.get(c.env, `exports/${row.id}/${f.name}`);
    if (obj) entries[f.name] = obj.bytes;
  }
  const zip = zipSync(entries, { level: 0 });
  const fname = encodeURIComponent(`${cleanName(row.name || row.templateId)}.zip`);
  return new Response(zip as unknown as ArrayBuffer, {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename*=UTF-8''${fname}` },
  });
});

/** Файлы экспорта: D1 exports/<id>/<имя>. */
export async function sendExportFile(env: Env, rel: string): Promise<Response> {
  const relSafe = safeRel(rel);
  if (!relSafe) return new Response("Недопустимый путь", { status: 400 });
  const obj = await fileStore.get(env, `exports/${relSafe}`);
  if (!obj) return new Response("Not found", { status: 404 });
  return new Response(obj.bytes as unknown as BodyInit, { headers: { "Content-Type": obj.mime, "Cache-Control": "no-cache" } });
}

// ── Перевод (OpenAI, как на Node-сервере) ─────────────────────────────────────
studio.post("/translate", async (c) => {
  const key = (c.env as Env & { OPENAI_API_KEY?: string }).OPENAI_API_KEY;
  if (!key) {
    return c.json({ error: "Перевод не настроен: добавьте секрет OPENAI_API_KEY в настройках воркера и перезапустите." }, 503);
  }
  const b: any = await c.req.json().catch(() => ({}));
  const items: unknown = b.items;
  const from = b.from === "en" ? "en" : "ru";
  const to = from === "ru" ? "en" : "ru";
  if (!Array.isArray(items) || items.length === 0 || !items.every((x) => typeof x === "string")) {
    return c.json({ error: "Нечего переводить" }, 400);
  }
  if (items.length > 40 || items.join("").length > 6000) return c.json({ error: "Слишком много текста для перевода" }, 400);

  const prompt: any = (await getDoc(c.env, "prompt", "translate").catch(() => null)) ?? {};
  const glossary: any = (await getDoc(c.env, "brand", "glossary").catch(() => null)) ?? { terms: [] };
  const voice = String((await getDoc(c.env, "brand", "voice").catch(() => null)) ?? "");
  const names = { ru: "русского", en: "английского" } as const;
  const target = { ru: "русский", en: "английский" } as const;
  const terms = (glossary.terms ?? []).map((t: any) => `${t.ru} = ${t.en}${t.note ? ` (${t.note})` : ""}`).join("\n");
  const system = String(prompt.system ?? "Переведи тексты. Ответ: JSON {\"items\": [...]}")
    .replace("{from}", `${names[from]}`)
    .replace("{to}", `${target[to]}`)
    .replace("{voice}", voice.replace(/\s+/g, " ").slice(0, 700) || "дружелюбный, без канцелярита")
    .replace("{glossary}", terms);

  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: (c.env as Env & { OPENAI_TEXT_MODEL?: string }).OPENAI_TEXT_MODEL || prompt.model || "gpt-4o-mini",
        response_format: { type: "json_object" },
        temperature: 0.2,
        messages: [
          { role: "system", content: system },
          { role: "user", content: JSON.stringify({ items }) },
        ],
      }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    return c.json({ error: `Не удалось связаться с сервисом перевода: ${(e as Error).message}` }, 502);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return c.json({ error: `Сервис перевода ответил ошибкой ${res.status}. ${text.slice(0, 200)}` }, 502);
  }
  try {
    const json: any = await res.json();
    const out = JSON.parse(json.choices?.[0]?.message?.content ?? "{}");
    if (!Array.isArray(out.items) || out.items.length !== items.length) throw new Error("неверное число элементов");
    return c.json({ items: out.items.map((x: unknown) => String(x ?? "")) });
  } catch (e) {
    return c.json({ error: `Не удалось разобрать ответ перевода: ${(e as Error).message}` }, 502);
  }
});
