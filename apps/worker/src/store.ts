// Хранилище: таблица docs(kind, id, data, updated_at) в D1 + файлы в R2 (FILES)
// и начальный снимок в статике (/seed/snapshot.json, /seed/files/…).
// Схема создаётся при первом запросе, сид-данные импортируются один раз (метка meta/seeded).

export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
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
  await env.DB.prepare(SCHEMA).run();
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
