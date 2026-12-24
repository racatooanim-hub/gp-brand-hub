/**
 * Статическая сборка хаба (npm run build:static): сервера нет, поэтому все запросы к /api
 * обрабатываются здесь, прямо в браузере.
 * Исходные данные лежат в data.bin рядом с index.html (зашифрованный снимок, его собирает scripts/build-static.mjs),
 * правки пользователя хранятся в localStorage, загруженные картинки в IndexedDB. У каждого браузера свои правки.
 */
import { replacedAsset, formatsForSize, type AssetMeta } from "@gp/core";
import { onUnlock, openSealed } from "./session";

export const STATIC = import.meta.env.VITE_STATIC === "1";

type Json = any;
interface Snapshot {
  brand: Json;
  assets: AssetMeta[];
  templates: Json[];
  prompts: { core: Json; items: Json[] };
  versions: Record<string, Json[]>;
  builtAt: string;
}

/** Ключи в localStorage. Префикс общий, чтобы «Сбросить демо» убирало всё разом. */
const LS = "gpbh:";
const NO_SERVER = "В веб-версии хаба это недоступно: нужен сервер. Работает в полной версии.";

let snap: Snapshot;
const state: {
  brand: Json;
  assets: AssetMeta[];
  templates: Json[];
  prompts: { core: Json; items: Json[] };
  versions: Record<string, Json[]>;
  drafts: Json[];
  exports: Json[];
  changes: Json[];
} = {} as never;

/** Картинки, загруженные пользователем в этом браузере: id ассета → { файл → objectURL } */
const localFiles: Record<string, Record<string, string>> = {};

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(LS + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: keyof typeof state) {
  try {
    localStorage.setItem(LS + key, JSON.stringify(state[key]));
  } catch {
    /* переполнено: правка живёт до перезагрузки */
  }
}

// ── IndexedDB для загруженных картинок ───────────────────────────────────────
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open("gpbh-files", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbPut(key: string, blob: Blob) {
  const db = await idb();
  await new Promise<void>((res, rej) => {
    const tx = db.transaction("files", "readwrite");
    tx.objectStore("files").put(blob, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
async function idbAll(): Promise<[string, Blob][]> {
  const db = await idb();
  return new Promise((res, rej) => {
    const out: [string, Blob][] = [];
    const cur = db.transaction("files").objectStore("files").openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c) return res(out);
      out.push([String(c.key), c.value as Blob]);
      c.continue();
    };
    cur.onerror = () => rej(cur.error);
  });
}

/** URL файла ассета: загруженные в этом браузере берутся из памяти, остальные лежат в сборке. */
export function staticAssetFile(id: string, file: string): string | null {
  return localFiles[id]?.[file] ?? null;
}

// ── Живые обновления: подменяем EventSource ──────────────────────────────────
const sources = new Set<FakeEventSource>();
class FakeEventSource extends EventTarget {
  onerror: ((e: Event) => void) | null = null;
  constructor() {
    super();
    sources.add(this);
    setTimeout(() => this.dispatchEvent(new MessageEvent("hello", { data: "{}" })), 0);
    // Сторож в live.tsx ждёт ping не реже раза в 40 с
    const t = setInterval(() => (sources.has(this) ? this.dispatchEvent(new MessageEvent("ping", { data: "{}" })) : clearInterval(t)), 15000);
  }
  close() {
    sources.delete(this);
  }
}
function emit(topic: string) {
  for (const s of sources) s.dispatchEvent(new MessageEvent("change", { data: JSON.stringify({ topic }) }));
}

function log(what: string, summary: string) {
  state.changes.unshift({ ts: new Date().toISOString(), who: "в этом браузере", what, summary });
  state.changes = state.changes.slice(0, 200);
  save("changes");
}

const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fail = (error: string, status = 400) => ok({ error }, status);
const sortTemplates = (list: Json[]) => [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.title).localeCompare(String(b.title), "ru"));

// ── Загрузка картинки в браузере (вместо sharp на сервере) ───────────────────
async function toWebp(bmp: ImageBitmap, max: number, q: number): Promise<Blob> {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Не удалось сжать картинку"))), "image/webp", q));
}
async function createLocalAsset(file: File, category: string, target?: string): Promise<AssetMeta> {
  const bmp = await createImageBitmap(file);
  const image = await toWebp(bmp, 4096, 0.9);
  const preview = await toWebp(bmp, 640, 0.8);
  const base = file.name.replace(/\.[^.]+$/, "");
  const id = target || `${base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "asset"}-${Math.random().toString(16).slice(2, 8)}`;
  await idbPut(`${id}/image.webp`, image);
  await idbPut(`${id}/preview.webp`, preview);
  for (const url of Object.values(localFiles[id] ?? {})) URL.revokeObjectURL(url);
  localFiles[id] = { "image.webp": URL.createObjectURL(image), "preview.webp": URL.createObjectURL(preview) };
  const now = new Date().toISOString();
  const meta = {
    id,
    name: base,
    category: category || "backgrounds",
    status: "approved",
    tags: [],
    formats: formatsForSize(bmp.width, bmp.height, state.brand.formats?.items ?? []),
    safeZone: null,
    author: "",
    createdAt: now,
    updatedAt: now,
    source: { type: "uploaded", origin: file.name },
    original: "image.webp",
    width: bmp.width,
    height: bmp.height,
    hasAlpha: /png|webp|svg/i.test(file.type),
    dominant: "#1e1e1e",
    bytes: file.size,
  } as unknown as AssetMeta;
  bmp.close();
  return meta;
}

// ── Маршруты ──────────────────────────────────────────────────────────────────
async function route(method: string, url: URL, init: RequestInit | undefined): Promise<Response> {
  const p = url.pathname.replace(/^.*?\/api\//, "/api/");
  const m = (re: RegExp) => p.match(re);
  const body = async () => {
    const b = init?.body;
    if (typeof b === "string") return JSON.parse(b);
    return {};
  };
  let r: RegExpMatchArray | null;

  if (method === "GET") {
    if (p === "/api/health") return ok({ ok: true, version: "static" });
    if (p === "/api/brand") return ok(state.brand);
    if (p === "/api/formats") return ok(state.brand.formats?.items ?? []);
    if (p === "/api/changelog") return ok(state.changes.slice(0, Number(url.searchParams.get("limit")) || 50));
    if (p === "/api/assets") return ok(state.assets);
    if ((r = m(/^\/api\/assets\/([^/]+)$/))) {
      const a = state.assets.find((x) => x.id === r![1]);
      return a ? ok(a) : fail("Ассет не найден", 404);
    }
    if (p === "/api/templates") {
      const all = url.searchParams.get("all") === "1";
      return ok(sortTemplates(state.templates.filter((t) => all || (t.enabled !== false && !t.archived))));
    }
    if ((r = m(/^\/api\/templates\/([^/]+)$/))) {
      const t = state.templates.find((x) => x.id === r![1]);
      return t ? ok(t) : fail("Шаблон не найден", 404);
    }
    if (p === "/api/drafts") return ok([...state.drafts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    if ((r = m(/^\/api\/drafts\/([^/]+)$/))) {
      const d = state.drafts.find((x) => x.id === r![1]);
      return d ? ok(d) : fail("Черновик не найден", 404);
    }
    if (p === "/api/exports") return ok(state.exports);
    if (p === "/api/prompts") return ok(state.prompts);
    if ((r = m(/^\/api\/prompts\/([^/]+)\/versions$/))) {
      const id = r[1];
      const cur = id === "core" ? state.prompts.core : state.prompts.items.find((x) => x.id === id);
      const list: Json[] = [...(state.versions[id] ?? [])];
      if (cur && !list.some((v) => v.version === cur.version)) list.push({ version: cur.version, updatedAt: cur.updatedAt, text: cur.text, title: cur.title, negative: cur.negative, image: cur.image ?? null, name: cur.versionName ?? null, rating: cur.rating ?? null });
      return ok(list.sort((a, b) => b.version - a.version));
    }
    if (p === "/api/video/status") return ok({ ffmpeg: false });
    return fail("Не найдено", 404);
  }

  // ── Бренд
  if (method === "PUT" && (r = m(/^\/api\/brand\/file\/([^/]+)$/))) {
    const key = r[1];
    if (!["tokens", "glossary", "voice", "formats", "logos", "motion", "decor"].includes(key)) return fail("Неизвестный файл бренда", 404);
    let { content } = await body();
    if (key !== "voice" && typeof content === "string") {
      try {
        content = JSON.parse(content);
      } catch (e) {
        return fail(`Невалидный JSON: ${(e as Error).message}`);
      }
    }
    state.brand = { ...state.brand, [key]: content };
    save("brand");
    log(key, `Изменён ${key}`);
    emit("brand");
    return ok({ ok: true });
  }

  // ── Шаблоны
  if (method === "PUT" && (r = m(/^\/api\/templates\/([^/]+)$/))) {
    const next = await body();
    const i = state.templates.findIndex((t) => t.id === r![1]);
    if (i < 0) return fail("Шаблон не найден. Новый шаблон делается копией существующего.", 404);
    if (next.id !== r[1]) return fail("id шаблона менять нельзя: сделайте копию с новым id");
    state.templates[i] = next;
    save("templates");
    log("templates", `Шаблон «${next.title}» изменён`);
    emit("templates");
    return ok(next);
  }
  if (method === "POST" && (r = m(/^\/api\/templates\/([^/]+)\/duplicate$/))) {
    const src = state.templates.find((t) => t.id === r![1]);
    if (!src) return fail("Шаблон не найден", 404);
    const b = await body();
    const taken = new Set(state.templates.map((t) => t.id));
    let id = String(b.id ?? "").trim();
    if (!id) {
      let k = 2;
      while (taken.has(`${src.id}-${k}`)) k++;
      id = `${src.id}-${k}`;
    }
    if (taken.has(id)) return fail(`Шаблон «${id}» уже есть`, 409);
    const copy = { ...structuredClone(src), id, title: String(b.title ?? "").trim() || `${src.title} (копия)`, enabled: false, archived: false, order: (src.order ?? 0) + 0.5 };
    state.templates = sortTemplates([...state.templates, copy]).map((t, i) => ({ ...t, order: i + 1 }));
    save("templates");
    log("templates", `Создан шаблон «${copy.title}» копией «${src.title}»`);
    emit("templates");
    return ok(state.templates.find((t) => t.id === id), 201);
  }
  if (method === "POST" && p === "/api/templates/order") {
    const ids: string[] = (await body()).ids ?? [];
    const rest = sortTemplates(state.templates.filter((t) => !ids.includes(t.id)));
    const ordered = [...ids.map((id) => state.templates.find((t) => t.id === id)).filter(Boolean), ...rest];
    state.templates = ordered.map((t, i) => ({ ...t, order: i + 1 }));
    save("templates");
    log("templates", "Изменён порядок шаблонов в студии");
    emit("templates");
    return ok({ ok: true, changed: ordered.length });
  }

  // ── Черновики
  if (method === "POST" && p === "/api/drafts") {
    const b = await body();
    if (!b.templateId) return fail("Не указан шаблон");
    const now = new Date().toISOString();
    const d = { id: newId("d"), name: b.name ?? "", templateId: b.templateId, data: b.data ?? {}, author: "", createdAt: now, updatedAt: now, archivedAt: null, archivedBy: null };
    state.drafts.unshift(d);
    save("drafts");
    return ok(d, 201);
  }
  if (method === "PUT" && (r = m(/^\/api\/drafts\/([^/]+)$/))) {
    const d = state.drafts.find((x) => x.id === r![1]);
    if (!d) return fail("Черновик не найден", 404);
    const b = await body();
    Object.assign(d, { name: b.name ?? d.name, templateId: b.templateId ?? d.templateId, data: b.data ?? d.data, updatedAt: new Date().toISOString() });
    save("drafts");
    return ok(d);
  }
  if (method === "POST" && (r = m(/^\/api\/drafts\/([^/]+)\/(archive|restore)$/))) {
    const d = state.drafts.find((x) => x.id === r![1]);
    if (!d) return fail("Черновик не найден", 404);
    d.archivedAt = r[2] === "archive" ? new Date().toISOString() : null;
    d.archivedBy = null;
    save("drafts");
    log("drafts", `Черновик «${d.name || d.templateId}» ${r[2] === "archive" ? "в архиве" : "возвращён из архива"}`);
    return ok(d);
  }
  if (method === "DELETE" && (r = m(/^\/api\/drafts\/([^/]+)$/))) {
    const d = state.drafts.find((x) => x.id === r![1]);
    if (!d) return fail("Черновик не найден", 404);
    if (!d.archivedAt) return fail("Удалить можно только архивный черновик: сначала отправьте его в архив", 400);
    state.drafts = state.drafts.filter((x) => x.id !== r![1]);
    save("drafts");
    log("drafts", `Черновик «${d.name || d.templateId}» удалён навсегда`);
    return ok({ ok: true });
  }

  // ── История экспорта: файлы уже скачаны браузером, храним только запись
  if (method === "POST" && p === "/api/exports") {
    const fd = init?.body instanceof FormData ? init.body : null;
    const meta = JSON.parse(String(fd?.get("meta") ?? "{}"));
    const files = (fd?.getAll("files") ?? []).filter((f): f is File => f instanceof File);
    const row = {
      id: newId("e"),
      draftId: meta.draftId ?? null,
      name: String(meta.name ?? ""),
      templateId: meta.templateId,
      data: meta.data ?? {},
      // Файлов в веб-версии нет: превью и ZIP истории не показываем
      files: [] as Json[],
      count: files.length,
      author: "",
      createdAt: new Date().toISOString(),
    };
    state.exports.unshift(row);
    state.exports = state.exports.slice(0, 50);
    save("exports");
    log("exports", `Экспорт «${row.name || row.templateId}»: ${files.length} файл(ов)`);
    return ok(row, 201);
  }
  if (method === "DELETE" && (r = m(/^\/api\/exports\/([^/]+)$/))) {
    state.exports = state.exports.filter((x) => x.id !== r![1]);
    save("exports");
    return ok({ ok: true });
  }

  // ── Ассеты
  if (method === "POST" && p === "/api/assets") {
    const fd = init?.body instanceof FormData ? init.body : null;
    const files = (fd?.getAll("files") ?? []).filter((f): f is File => f instanceof File);
    if (!files.length) return fail("Не передано ни одного файла");
    const category = String(fd?.get("category") ?? "");
    const target = String(fd?.get("replaceId") ?? "");
    if (target) {
      const i = state.assets.findIndex(a => a.id === target);
      if (i < 0 || files.length !== 1) return fail("Нужен один файл и существующий ассет");
      const next = replacedAsset(state.assets[i], await createLocalAsset(files[0], category, target));
      state.assets[i] = next;
      save("assets");
      emit("assets");
      return ok({ created: [next], failed: [] });
    }
    const created: AssetMeta[] = [];
    const failed: { name: string; error: string }[] = [];
    for (const f of files) {
      try {
        created.push(await createLocalAsset(f, category));
      } catch (e) {
        failed.push({ name: f.name, error: `Не удалось обработать картинку: ${(e as Error).message}` });
      }
    }
    state.assets = [...created, ...state.assets];
    save("assets");
    if (created.length) log("assets", `Загружено: ${created.map((x) => x.name).join(", ")}`);
    emit("assets");
    return ok({ created, failed }, created.length ? 201 : 400);
  }
  if (method === "PATCH" && (r = m(/^\/api\/assets\/([^/]+)$/))) {
    const i = state.assets.findIndex((x) => x.id === r![1]);
    if (i < 0) return fail("Ассет не найден", 404);
    const b = await body();
    const allowed = ["name", "category", "status", "safeZone", "formats", "tags"];
    const patch = Object.fromEntries(Object.entries(b).filter(([k]) => allowed.includes(k)));
    state.assets[i] = { ...state.assets[i], ...patch, updatedAt: new Date().toISOString() } as AssetMeta;
    save("assets");
    emit("assets");
    return ok(state.assets[i]);
  }
  if (method === "DELETE" && (r = m(/^\/api\/assets\/([^/]+)$/))) {
    const a = state.assets.find((x) => x.id === r![1]);
    if (!a) return fail("Ассет не найден", 404);
    state.assets = state.assets.filter((x) => x.id !== a.id);
    save("assets");
    log("assets", `«${a.name}» удалён`);
    emit("assets");
    return ok({ ok: true });
  }

  // ── Промпты
  // Версия растёт, только когда меняется сам текст (как на сервере). Оценка и заметки версию не трогают.
  const versionEntry = (x: Json) => ({ version: x.version, updatedAt: x.updatedAt, text: x.text, title: x.title, negative: x.negative, image: x.image ?? null, name: x.versionName ?? null, rating: x.rating ?? null });
  const pushVersion = (id: string, x: Json) => {
    const rest = (state.versions[id] ?? []).filter((v: Json) => v.version !== x.version);
    state.versions = { ...state.versions, [id]: [versionEntry(x), ...rest] };
  };
  if (method === "PUT" && p === "/api/prompts/core") {
    const b = await body();
    const prev = state.prompts.core ?? {};
    const keys = ["text", "negative", "adapt", "refs", "formatHints"];
    const changed = keys.some((k) => k in b && JSON.stringify(b[k]) !== JSON.stringify(prev[k]));
    if (!changed) return ok(prev);
    if (!(state.versions.core ?? []).some((v: Json) => v.version === prev.version)) pushVersion("core", prev);
    const next = { ...prev, ...b, version: (prev.version ?? 0) + 1, image: null, rating: null, versionName: null, updatedAt: new Date().toISOString() };
    state.prompts = { ...state.prompts, core: next };
    pushVersion("core", next);
    save("prompts");
    save("versions");
    log("prompts", `Стилевое ядро обновлено (версия ${next.version})`);
    emit("prompts");
    return ok(next);
  }
  if (method === "PUT" && (r = m(/^\/api\/prompts\/([^/]+)\/versions\/(\d+)\/image$/))) {
    const [id, version] = [r[1], Number(r[2])];
    const image = (await body()).image ?? null;
    const list = state.versions[id] ?? [];
    const cur = id === "core" ? state.prompts.core : state.prompts.items.find((x) => x.id === id);
    if (!cur) return fail("Промпт не найден", 404);
    if (cur.version === version) {
      const next = { ...cur, image };
      state.prompts = id === "core" ? { ...state.prompts, core: next } : { ...state.prompts, items: state.prompts.items.map((x) => (x.id === id ? next : x)) };
      if (!list.some((v: Json) => v.version === version)) pushVersion(id, next);
    } else if (!list.some((v: Json) => v.version === version)) return fail("Версия не найдена", 404);
    state.versions = { ...state.versions, [id]: (state.versions[id] ?? []).map((v: Json) => (v.version === version ? { ...v, image } : v)) };
    save("prompts");
    save("versions");
    emit("prompts");
    return ok({ ok: true });
  }
  if (method === "PUT" && (r = m(/^\/api\/prompts\/([^/]+)\/versions\/(\d+)\/meta$/))) {
    const [id, version] = [r[1], Number(r[2])];
    const b = await body();
    const patch: Json = {};
    if ("name" in b) patch.versionName = String(b.name ?? "").trim().slice(0, 60) || null;
    if ("rating" in b) patch.rating = typeof b.rating === "number" && b.rating > 0 ? Math.min(5, Math.round(b.rating)) : null;
    const list = state.versions[id] ?? [];
    const cur = id === "core" ? state.prompts.core : state.prompts.items.find((x) => x.id === id);
    if (!cur) return fail("Промпт не найден", 404);
    if (cur.version === version) {
      const next = { ...cur, ...patch };
      state.prompts = id === "core" ? { ...state.prompts, core: next } : { ...state.prompts, items: state.prompts.items.map((x) => (x.id === id ? next : x)) };
      if (!list.some((v: Json) => v.version === version)) pushVersion(id, next);
    } else if (!list.some((v: Json) => v.version === version)) return fail("Версия не найдена", 404);
    const mapped = { ...("versionName" in patch ? { name: patch.versionName } : {}), ..."rating" in patch ? { rating: patch.rating } : {} };
    state.versions = { ...state.versions, [id]: (state.versions[id] ?? []).map((v: Json) => (v.version === version ? { ...v, ...mapped } : v)) };
    save("prompts");
    save("versions");
    emit("prompts");
    return ok({ ok: true });
  }
  if (method === "PUT" && (r = m(/^\/api\/prompts\/([^/]+)$/))) {
    const id = r[1];
    const b = await body();
    const prev = state.prompts.items.find((x) => x.id === id);
    const keys = ["title", "purpose", "text", "defaultSubject", "transparent", "models"];
    const changed = !prev || keys.some((k) => JSON.stringify(b[k] ?? "") !== JSON.stringify(prev[k] ?? ""));
    const now = new Date().toISOString();
    const next = changed
      ? { ...(prev ?? {}), ...b, id, version: (prev?.version ?? 0) + 1, image: null, rating: null, versionName: null, updatedAt: now }
      : { ...prev, ...b, id, version: prev.version, image: prev.image ?? null, rating: prev.rating ?? null, versionName: prev.versionName ?? null, updatedAt: now };
    state.prompts = { ...state.prompts, items: prev ? state.prompts.items.map((x) => (x.id === id ? next : x)) : [...state.prompts.items, next] };
    if (changed) {
      if (prev && !(state.versions[id] ?? []).some((v: Json) => v.version === prev.version)) pushVersion(id, prev);
      pushVersion(id, next);
    }
    save("prompts");
    save("versions");
    log("prompts", `Промпт «${next.title}» сохранён (версия ${next.version})`);
    emit("prompts");
    return ok(next);
  }
  if (method === "DELETE" && (r = m(/^\/api\/prompts\/([^/]+)$/))) {
    const prev = state.prompts.items.find((x) => x.id === r![1]);
    if (!prev) return fail("Промпт не найден", 404);
    state.prompts = { ...state.prompts, items: state.prompts.items.filter((x) => x.id !== prev.id) };
    save("prompts");
    log("prompts", `Промпт «${prev.title}» удалён`);
    emit("prompts");
    return ok({ ok: true });
  }

  // Перевод, видео, загрузка логотипа: только с сервером
  return fail(NO_SERVER, 503);
}

// ── Установка ─────────────────────────────────────────────────────────────────
// Данные грузятся только после входа (static/session.ts): до этого запросы к /api ждут
let markReady!: () => void;
const ready = new Promise<void>((res) => (markReady = res));

async function init(key: CryptoKey) {
  const res = await realFetch("./data.bin", { cache: "no-cache" });
  if (!res.ok) throw new Error("Рядом с хабом нет data.bin. Пересоберите архив.");
  const plain = await openSealed(await res.arrayBuffer(), key).catch(() => {
    // Ключ из прошлой сессии к новой сборке не подходит
    throw new Error("Хаб обновился, войдите заново.");
  });
  snap = JSON.parse(new TextDecoder().decode(plain)) as Snapshot;
  // Файлы, загруженные пользователем в этом браузере (IndexedDB): их ассеты живут
  // рядом со снимком и переживают новую сборку — на них могут ссылаться черновики.
  let uploadedIds = new Set<string>();
  try {
    for (const [key, blob] of await idbAll()) {
      const [id, file] = key.split("/");
      uploadedIds.add(id);
      (localFiles[id] ??= {})[file] = URL.createObjectURL(blob);
    }
  } catch {
    /* IndexedDB недоступен (приватный режим): загруженные картинки не переживут перезагрузку */
  }
  // Новая сборка: сбрасываем данные, которые берутся из снимка и могут устареть
  // (бренд, шаблоны, промпты, версии, журнал), но сохраняем то, что создал
  // пользователь: черновики, историю экспорта и свои загруженные картинки.
  const rebuilt = localStorage.getItem(LS + "built") !== snap.builtAt;
  let uploaded: AssetMeta[] = [];
  if (rebuilt) {
    uploaded = load<AssetMeta[]>("assets", []).filter((a) => uploadedIds.has(a.id));
    for (const k of ["brand", "templates", "prompts", "versions", "changes", "assets"]) localStorage.removeItem(LS + k);
    localStorage.setItem(LS + "built", snap.builtAt);
  }
  state.brand = load("brand", snap.brand);
  state.templates = load("templates", snap.templates);
  state.prompts = load("prompts", snap.prompts);
  state.versions = load("versions", snap.versions);
  state.drafts = load("drafts", []);
  state.exports = load("exports", []);
  state.changes = load("changes", []);
  if (rebuilt) {
    // Снимок обновился: правки к ассетам снимка устарели вместе с ним, свои файлы оставляем
    state.assets = [...uploaded, ...snap.assets.filter(a => !uploadedIds.has(a.id))];
    localStorage.setItem(LS + "assets", JSON.stringify(state.assets));
  } else {
    state.assets = load("assets", snap.assets);
  }
}

/** Стереть все правки этого браузера и вернуться к данным сборки. */
export async function resetStatic() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(LS)) localStorage.removeItem(k);
  try {
    indexedDB.deleteDatabase("gpbh-files");
  } catch {
    /* нет базы */
  }
  location.reload();
}

const realFetch: typeof fetch = window.fetch.bind(window);

if (STATIC) {
  onUnlock(async (key) => {
    await init(key);
    markReady();
  });
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, location.href);
    const local = url.origin === location.origin;
    if (local && url.pathname.startsWith("/api/")) {
      await ready;
      try {
        return await route((init?.method ?? "GET").toUpperCase(), url, init);
      } catch (e) {
        return fail((e as Error).message, 500);
      }
    }
    // Абсолютные /files/… в веб-версии лежат рядом с index.html
    if (local && url.pathname.startsWith("/files/")) return realFetch("." + url.pathname + url.search, init);
    return realFetch(input, init);
  };
  (window as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
}

export const staticReady = () => (STATIC ? ready : Promise.resolve());
