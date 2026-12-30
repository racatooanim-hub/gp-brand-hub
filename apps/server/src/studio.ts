import { readTemplates } from "./templates";
import { pipeline } from "../../pipeline";
import { emit } from "./events";
import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { zipSync } from "fflate";
import { DIRS, readJson, safeJoin, writeFileAtomic, MIME } from "./config";
import { db, drafts, exportsTable, newId, type ExportFile } from "./db";
import { logChange } from "./changelog";
import { parseProfilePatch, type Profile } from "../../accounts";
import { OWNER, initUsersTable, userRow } from "./users";

export const studio = new Hono<{ Variables: { user: string } }>();

db.exec("CREATE TABLE IF NOT EXISTS pipeline (id TEXT PRIMARY KEY, data TEXT NOT NULL)");
if (!db.prepare("PRAGMA table_info(pipeline)").all().some(col => col.name === "image")) {
  db.exec("ALTER TABLE pipeline ADD COLUMN image BLOB");
}
studio.route("/pipeline", pipeline(() => ({
  template: async id => (await readTemplates()).find(t => t.id === id),
  openDraft: async (id, templateId, name, data, author) => {
    const now = new Date().toISOString();
    const result = db.prepare("INSERT OR IGNORE INTO drafts (id,name,template_id,data,author,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .run(id,name,templateId,JSON.stringify(data),author,now,now);
    if (result.changes) emit("drafts");
  },
  list: async () => db.prepare("SELECT data FROM pipeline").all().map(row => JSON.parse(String(row.data))),
  get: async id => JSON.parse(String(db.prepare("SELECT data FROM pipeline WHERE id=?").get(id)?.data ?? "null")),
  hasActivePost: async id => {
    const draft = drafts.get(id);
    return !!draft && !draft.archivedAt;
  },
  image: async id => (db.prepare("SELECT image FROM pipeline WHERE id=?").get(id)?.image as Uint8Array | null) ?? null,
  remove: async (id, revision) => {
    const result = db.prepare("DELETE FROM pipeline WHERE id=? AND json_extract(data,'$.revision')=?").run(id, revision);
    if (result.changes) emit("pipeline");
    return !!result.changes;
  },
  save: async (task, revision, image) => {
    const data = JSON.stringify(task);
    const result = revision
      ? db.prepare("UPDATE pipeline SET data=? WHERE id=? AND json_extract(data,'$.revision')=?").run(data, task.id, revision)
      : db.prepare("INSERT INTO pipeline(id,data,image) VALUES(?,?,?)").run(task.id, data, image ?? null);
    if (result.changes) emit("pipeline");
    return !!result.changes;
  },
})));

// ── Черновики ─────────────────────────────────────────────────────────────────
studio.get("/likes", (c) =>
  c.json(db.prepare("SELECT id FROM likes WHERE login = ?").all(c.get("user")).map((row) => row.id)));

studio.get("/likes/summary", (c) => {
  const out: Record<string, string[]> = {};
  for (const row of db.prepare("SELECT login, id FROM likes WHERE login <> ? ORDER BY login").all(c.get("user"))) (out[String(row.id)] ??= []).push(String(row.login));
  return c.json(out);
});

studio.put("/likes/:key", async (c) => {
  const key = c.req.param("key");
  const body = await c.req.json().catch(() => null);
  if (!/^(asset|draft|export):.{1,256}$/.test(key) || typeof body?.liked !== "boolean") {
    return c.json({ error: "Некорректная отметка" }, 400);
  }
  if (body.liked) db.prepare("INSERT OR IGNORE INTO likes (login, id) VALUES (?, ?)").run(c.get("user"), key);
  else db.prepare("DELETE FROM likes WHERE login = ? AND id = ?").run(c.get("user"), key);
  emit("likes");
  return c.json({ ok: true });
});

const LOCAL_NAME = "Локальный пользователь";
initUsersTable(db);
const profileOf = (login: string): Profile => {
  const r = db.prepare("SELECT name, avatar, updated_at FROM profiles WHERE login = ?").get(login);
  const u = userRow(db, login);
  return {
    login,
    ...(u?.title ? { title: u.title } : {}),
    name: String(r?.name || u?.name || (login === "local" ? LOCAL_NAME : login)),
    avatar: (r?.avatar as string | null) ?? null,
    updatedAt: (r?.updated_at as string | null) ?? null,
  };
};

studio.get("/me", (c) => {
  const { login, name, avatar, title } = profileOf(c.get("user"));
  return c.json({ login, name, avatar, title: title ?? "", admin: login === OWNER });
});

studio.get("/profiles", (c) => {
  const logins = new Set(["local", ...db.prepare("SELECT login FROM profiles").all().map((r) => String(r.login)), ...db.prepare("SELECT login FROM users").all().map((r) => String(r.login))]);
  return c.json([...logins].map(profileOf));
});

studio.put("/me", async (c) => {
  const me = c.get("user");
  const body: any = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "Некорректный запрос" }, 400);
  if (body.login !== undefined && body.login !== me) return c.json({ error: "Можно менять только свой профиль" }, 403);
  const patch = parseProfilePatch(body);
  if ("error" in patch) return c.json({ error: patch.error }, patch.status);
  const cur = profileOf(me);
  const name = patch.name === undefined ? cur.name : patch.name || (me === "local" ? LOCAL_NAME : me);
  const avatar = patch.avatar === undefined ? cur.avatar : patch.avatar;
  const updatedAt = new Date().toISOString();
  db.prepare("INSERT OR REPLACE INTO profiles (login, name, avatar, updated_at) VALUES (?,?,?,?)").run(me, name, avatar, updatedAt);
  db.prepare("UPDATE users SET name = ? WHERE login = ?").run(name, me);
  emit("profiles");
  return c.json({ login: me, name, avatar, updatedAt, ...(cur.title ? { title: cur.title } : {}) });
});

studio.get("/drafts", (c) => c.json(drafts.list()));

studio.get("/drafts/:id", (c) => {
  const d = drafts.get(c.req.param("id"));
  return d ? c.json(d) : c.json({ error: "Черновик не найден" }, 404);
});

studio.post("/drafts", async (c) => {
  const b: any = await c.req.json().catch(() => ({}));
  if (typeof b.templateId !== "string" || !b.templateId) return c.json({ error: "Не указан шаблон" }, 400);
  const draft = drafts.create({ name: b.name, templateId: b.templateId, data: b.data ?? {}, author: c.get("user") });
  emit("drafts");
  return c.json(draft, 201);
});

studio.put("/drafts/:id", async (c) => {
  const b: any = await c.req.json().catch(() => ({}));
  const d = drafts.update(c.req.param("id"), { name: b.name, templateId: b.templateId, data: b.data });
  if (d) emit("drafts");
  return d ? c.json(d) : c.json({ error: "Черновик не найден" }, 404);
});

studio.post("/drafts/:id/archive", async (c) => {
  const d = drafts.setArchived(c.req.param("id"), c.get("user"));
  if (!d) return c.json({ error: "Черновик не найден" }, 404);
  emit("drafts");
  await logChange("drafts", `Черновик «${d.name || d.templateId}» в архиве`, c.get("user"));
  return c.json(d);
});

studio.post("/drafts/:id/restore", async (c) => {
  const d = drafts.setArchived(c.req.param("id"), null);
  if (!d) return c.json({ error: "Черновик не найден" }, 404);
  emit("drafts");
  await logChange("drafts", `Черновик «${d.name || d.templateId}» возвращён из архива`, c.get("user"));
  return c.json(d);
});

studio.delete("/drafts/:id", async (c) => {
  const id = c.req.param("id");
  const d = drafts.get(id);
  if (!d) return c.json({ error: "Черновик не найден" }, 404);
  if (!d.archivedAt) return c.json({ error: "Удалить можно только архивный черновик: сначала отправьте его в архив" }, 400);
  drafts.remove(id);
  emit("drafts");
  await logChange("drafts", `Черновик «${d.name || d.templateId}» удалён навсегда`, c.get("user"));
  return c.json({ ok: true });
});

// ── Экспорты (история) ────────────────────────────────────────────────────────
/** Имя файла без путей и странных символов. */
function cleanName(name: string): string {
  const base = path.basename(name).replace(/[^\p{L}\p{N}._ -]+/gu, "_").replace(/^\.+/, "");
  return base.slice(0, 120) || "file";
}

studio.get("/exports", (c) => c.json(exportsTable.list(Number(c.req.query("limit")) || 100)));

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
  const dir = path.join(DIRS.exports, id);
  const info: ExportFile[] = [];
  const used = new Set<string>();
  const fileMeta: Record<string, { format?: string; lang?: string }> = meta.fileMeta ?? {};
  for (const f of files) {
    let name = cleanName(f.name);
    while (used.has(name)) name = `_${name}`;
    used.add(name);
    const buf = Buffer.from(await f.arrayBuffer());
    await writeFileAtomic(path.join(dir, name), buf);
    info.push({ name, size: buf.length, format: fileMeta[f.name]?.format ?? "", lang: fileMeta[f.name]?.lang ?? "" });
  }
  const row = exportsTable.create(id, {
    draftId: typeof meta.draftId === "string" ? meta.draftId : null,
    name: String(meta.name ?? ""),
    templateId: meta.templateId,
    data: meta.data ?? {},
    files: info,
    author: c.get("user"),
  });
  await logChange("exports", `Экспорт «${row.name || row.templateId}»: ${info.length} файл(ов)`);
  return c.json(row, 201);
});

studio.delete("/exports/:id", async (c) => {
  const id = c.req.param("id");
  const dir = safeJoin(DIRS.exports, id);
  if (!dir || !exportsTable.remove(id)) return c.json({ error: "Экспорт не найден" }, 404);
  await fs.promises.rm(dir, { recursive: true, force: true });
  await logChange("exports", `Экспорт ${id} удалён из истории`);
  return c.json({ ok: true });
});

studio.get("/exports/:id/zip", async (c) => {
  const row = exportsTable.get(c.req.param("id"));
  if (!row) return c.json({ error: "Экспорт не найден" }, 404);
  const entries: Record<string, Uint8Array> = {};
  for (const f of row.files) {
    const full = safeJoin(path.join(DIRS.exports, row.id), f.name);
    if (!full) continue;
    try {
      entries[f.name] = new Uint8Array(await fs.promises.readFile(full));
    } catch {
      /* файл удалён вручную, пропускаем */
    }
  }
  // Картинки уже сжаты, поэтому level 0
  const zip = zipSync(entries, { level: 0 });
  const fname = encodeURIComponent(`${cleanName(row.name || row.templateId)}.zip`);
  return c.body(zip as unknown as ArrayBuffer, 200, {
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename*=UTF-8''${fname}`,
  });
});

/** Файлы экспорта: /files/exports/<id>/<имя>. */
export async function sendExportFile(rel: string): Promise<Response> {
  const full = safeJoin(DIRS.exports, decodeURIComponent(rel));
  if (!full) return new Response("Недопустимый путь", { status: 400 });
  try {
    const stat = await fs.promises.stat(full);
    if (!stat.isFile()) return new Response("Not found", { status: 404 });
    const body = await fs.promises.readFile(full);
    return new Response(body, {
      headers: {
        "Content-Type": MIME[path.extname(full).toLowerCase()] ?? "application/octet-stream",
        "Cache-Control": "no-cache",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

// ── Перевод ───────────────────────────────────────────────────────────────────
studio.post("/translate", async (c) => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    return c.json(
      { error: "Перевод не настроен: добавьте OPENAI_API_KEY в файл .env рядом с package.json и перезапустите сервер." },
      503,
    );
  }
  const b: any = await c.req.json().catch(() => ({}));
  const items: unknown = b.items;
  const from = b.from === "en" ? "en" : "ru";
  const to = from === "ru" ? "en" : "ru";
  if (!Array.isArray(items) || items.length === 0 || !items.every((x) => typeof x === "string")) {
    return c.json({ error: "Нечего переводить" }, 400);
  }
  if (items.length > 40 || items.join("").length > 6000) return c.json({ error: "Слишком много текста для перевода" }, 400);

  const prompt: any = await readJson(path.join(DIRS.prompts, "translate.json")).catch(() => ({}));
  const glossary: any = await readJson(path.join(DIRS.brand, "glossary.json")).catch(() => ({ terms: [] }));
  const voice = await fs.promises.readFile(path.join(DIRS.brand, "voice.md"), "utf8").catch(() => "");
  const names = { ru: "русского", en: "английского" } as const;
  const target = { ru: "русский", en: "английский" } as const;
  const terms = (glossary.terms ?? [])
    .map((t: any) => `${t.ru} = ${t.en}${t.note ? ` (${t.note})` : ""}`)
    .join("\n");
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
        model: process.env.OPENAI_TEXT_MODEL || prompt.model || "gpt-4o-mini",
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
