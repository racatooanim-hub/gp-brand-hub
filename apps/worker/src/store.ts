// Хранилище: таблица docs(kind, id, data, updated_at) в D1 + файлы в D1 (таблица files ниже)
// и начальный снимок в статике (/seed/snapshot.json, /seed/files/…).
// Схема создаётся при первом запросе, сид-данные импортируются один раз (метка meta/seeded).

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

export const SCHEMA = `CREATE TABLE IF NOT EXISTS docs (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (kind, id)
)`;

let schemaReady = false;

export async function ensureSchema(env: Env): Promise<void> {
  if (schemaReady) return;
  await env.DB.batch([env.DB.prepare(SCHEMA), env.DB.prepare(BLOBS_SCHEMA), env.DB.prepare(BLOB_META_SCHEMA)]);
  schemaReady = true;
}

export async function getDoc<T>(env: Env, kind: string, id: string): Promise<T | null> {
  const row = await env.DB.prepare("SELECT data FROM docs WHERE kind = ? AND id = ?").bind(kind, id).first<{ data: string }>();
  return row ? (JSON.parse(row.data) as T) : null;
}

export async function listDocs<T>(env: Env, kind: string): Promise<T[]> {
  const { results } = await env.DB.prepare("SELECT data FROM docs WHERE kind = ?").bind(kind).all<{ data: string }>();
  return (results ?? []).map((r) => JSON.parse(r.data) as T);
}

export async function putDoc(env: Env, kind: string, id: string, data: unknown): Promise<void> {
  await env.DB.prepare("INSERT OR REPLACE INTO docs (kind, id, data, updated_at) VALUES (?,?,?,?)")
    .bind(kind, id, JSON.stringify(data), Date.now())
    .run();
}

export async function delDoc(env: Env, kind: string, id: string): Promise<boolean> {
  const r = await env.DB.prepare("DELETE FROM docs WHERE kind = ? AND id = ?").bind(kind, id).run();
  return (r.meta?.changes ?? 0) > 0;
}

// ── Сид ───────────────────────────────────────────────────────────────────────
export interface SeedSnapshot {
  builtAt: string;
  brand: Record<string, unknown> & { logos?: { items?: { id: string; file: string | null }[] } };
  assets: { id: string }[];
  templates: { id: string }[];
  prompts: { core: unknown; items: { id: string }[] };
  versions: Record<string, unknown[]>;
  /** Системный промпт перевода (prompts/translate.json), если есть */
  translate?: unknown;
}

let seeding: Promise<void> | null = null;

export async function fetchSeed(env: Env): Promise<SeedSnapshot> {
  const res = await env.ASSETS.fetch("http://assets/seed/snapshot.json");
  if (!res.ok) throw new Error(`Нет seed/snapshot.json в сборке (${res.status})`);
  return res.json() as Promise<SeedSnapshot>;
}

const CHUNK = 50;

/** Импортирует выбранные разделы снимка в docs. kinds: templates|brand|prompts|assets. */
export async function importSeed(env: Env, snap: SeedSnapshot, kinds: Set<string>): Promise<void> {
  const stmts: D1PreparedStatement[] = [];
  const put = (kind: string, id: string, data: unknown) =>
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO docs (kind, id, data, updated_at) VALUES (?,?,?,?)").bind(kind, id, JSON.stringify(data), Date.now()));

  if (kinds.has("brand")) {
    const b = snap.brand as Record<string, unknown>;
    for (const key of ["tokens", "glossary", "voice", "formats", "logos", "decor", "motion"]) {
      if (b[key] !== undefined && b[key] !== null) put("brand", key, b[key]);
    }
  }
  if (kinds.has("templates")) for (const t of snap.templates) put("template", t.id, t);
  if (kinds.has("assets")) for (const a of snap.assets) put("asset", a.id, a);
  if (kinds.has("prompts")) {
    put("prompt", "core", snap.prompts.core);
    for (const p of snap.prompts.items) put("prompt", p.id, p);
    if (snap.translate) put("prompt", "translate", snap.translate);
    for (const [id, list] of Object.entries(snap.versions)) {
      for (const v of list as { version: number }[]) put("phist", `${id}@${v.version}`, v);
    }
  }
  for (let i = 0; i < stmts.length; i += CHUNK) await env.DB.batch(stmts.slice(i, i + CHUNK));
}

/** Первый запрос на пустой базе: загружает сид. INSERT OR IGNORE по метке — повторный импорт идемпотентен. */
export async function ensureSeed(env: Env): Promise<void> {
  if (await getDoc(env, "meta", "seeded")) return;
  seeding ??= (async () => {
    const snap = await fetchSeed(env);
    await importSeed(env, snap, new Set(["brand", "templates", "prompts", "assets"]));
    await env.DB.prepare("INSERT OR IGNORE INTO docs (kind, id, data, updated_at) VALUES ('meta','seeded',?,?)")
      .bind(JSON.stringify({ at: new Date().toISOString(), builtAt: snap.builtAt }), Date.now())
      .run();
  })().finally(() => (seeding = null));
  await seeding;
}

// ── Файлы в D1 ────────────────────────────────────────────────────────────────
// R2 недоступен на бесплатном плане без карты: файлы лежат в двух таблицах —
// blob_meta(key, size, type, chunks) и blobs(key, idx, data) по FILE_CHUNK байт.
// Лимиты D1: ~2 МБ на значение и на запрос, ~100 выражений/параметров в batch —
// держим большой запас. Мета пишется последней: без неё обрыв записи читается как «нет файла».

export const BLOBS_SCHEMA = `CREATE TABLE IF NOT EXISTS blobs (
  key TEXT NOT NULL,
  idx INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (key, idx)
)`;

export const BLOB_META_SCHEMA = `CREATE TABLE IF NOT EXISTS blob_meta (
  key TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  type TEXT NOT NULL,
  chunks INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`;

export const FILE_CHUNK = 900_000;
const FILE_BATCH = 50;

export interface StoredFile {
  bytes: Uint8Array;
  mime: string;
  size: number;
}

export interface FileStore {
  put(env: Env, key: string, bytes: Uint8Array | ArrayBuffer, mime: string): Promise<void>;
  get(env: Env, key: string): Promise<StoredFile | null>;
  delete(env: Env, key: string): Promise<void>;
  deletePrefix(env: Env, prefix: string): Promise<void>;
  exists(env: Env, key: string): Promise<boolean>;
  list(env: Env, prefix: string): Promise<string[]>;
}

export function fileStatements(env: Env, key: string, bytes: Uint8Array | ArrayBuffer, mime: string) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const stmts: D1PreparedStatement[] = [env.DB.prepare("DELETE FROM blobs WHERE key = ?").bind(key)];
  const chunks = Math.max(1, Math.ceil(buf.byteLength / FILE_CHUNK));
  for (let i = 0; i < chunks; i++) {
    const part = buf.slice(i * FILE_CHUNK, (i + 1) * FILE_CHUNK);
    stmts.push(env.DB.prepare("INSERT INTO blobs (key, idx, data) VALUES (?,?,?)").bind(key, i, part.buffer as ArrayBuffer));
  }
  // meta — последним выражением последнего batch: читатель видит файл только целиком записанным
  stmts.push(env.DB.prepare("INSERT OR REPLACE INTO blob_meta (key, size, type, chunks, updated_at) VALUES (?,?,?,?,?)")
    .bind(key, buf.byteLength, mime, chunks, Date.now()));
  return stmts;
}

/** Бинарное хранилище поверх D1: ключи вида library/<id>/image.webp, brand/logos/x.png, exports/<id>/x. */
export const fileStore: FileStore = {
  async put(env, key, bytes, mime) {
    const stmts = fileStatements(env, key, bytes, mime);
    for (let i = 0; i < stmts.length; i += FILE_BATCH) await env.DB.batch(stmts.slice(i, i + FILE_BATCH));
  },

  async get(env, key) {
    const { results } = await env.DB.prepare(
      "SELECT m.size, m.type, b.data FROM blobs b JOIN blob_meta m ON m.key = b.key WHERE b.key = ? ORDER BY b.idx"
    ).bind(key).all<{ size: number; type: string; data: unknown }>();
    const meta = results[0];
    if (!meta) return null;
    const parts = results.map((r) => toBytes(r.data));
    const out = new Uint8Array(meta.size);
    let off = 0;
    for (const p of parts) {
      out.set(p, off);
      off += p.byteLength;
    }
    return { bytes: out.subarray(0, off), mime: meta.type, size: off };
  },

  async delete(env, key) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM blobs WHERE key = ?").bind(key),
      env.DB.prepare("DELETE FROM blob_meta WHERE key = ?").bind(key),
    ]);
  },

  async deletePrefix(env, prefix) {
    const esc = prefix.replace(/[%_\\]/g, (m) => `\\${m}`) + "%";
    await env.DB.batch([
      env.DB.prepare("DELETE FROM blobs WHERE key LIKE ? ESCAPE '\\'").bind(esc),
      env.DB.prepare("DELETE FROM blob_meta WHERE key LIKE ? ESCAPE '\\'").bind(esc),
    ]);
  },

  async exists(env, key) {
    return !!(await env.DB.prepare("SELECT 1 AS x FROM blob_meta WHERE key = ?").bind(key).first());
  },

  async list(env, prefix) {
    const esc = prefix.replace(/[%_\\]/g, (m) => `\\${m}`) + "%";
    const { results } = await env.DB.prepare("SELECT key FROM blob_meta WHERE key LIKE ? ESCAPE '\\' ORDER BY key").bind(esc).all<{ key: string }>();
    return (results ?? []).map((r) => r.key);
  },
};

/** BLOB из D1: ArrayBuffer в Workers API; в локальной miniflare приезжает массивом байт или base64-строкой. */
function toBytes(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (Array.isArray(v)) return Uint8Array.from(v as number[]);
  if (typeof v === "string") {
    try {
      const s = atob(v);
      const out = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    } catch {
      return new TextEncoder().encode(v);
    }
  }
  return new Uint8Array(0);
}
