import { afterDraftSave } from "./studio/draftWriter";
import { backgroundFile, type PostData as BackgroundPost } from "@gp/core";
import type { AssetMeta, BrandTokens, DecorItem, FormatItem, MotionConfig } from "@gp/core";
import { STATIC, staticAssetFile } from "./static/mock";

/** Облачная сборка (Cloudflare Workers): вход по cookie, нет SSE/видео. */
export const CLOUD = import.meta.env.MODE === "cloud";

export async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new Error("Нет связи с сервером. Проверьте, что он запущен (npm run dev).");
  }
  if (CLOUD && res.status === 401) window.dispatchEvent(new Event("gpbh:unauthorized"));
  if (!res.ok) {
    let msg = `Ошибка ${res.status}`;
    try {
      msg = (await res.json()).error || msg;
    } catch {
      /* тело не JSON */
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export interface LogoItem {
  id: string;
  title: string;
  file: string | null;
  bg: "dark" | "light" | "green";
  note?: string;
}

export interface BrandBundle {
  tokens: BrandTokens;
  glossary: { draft?: boolean; terms: { ru: string; en: string; note?: string }[] };
  voice: string;
  formats: { draft?: boolean; note?: string; items: FormatItem[] };
  motion: MotionConfig | null;
  /** Общий набор абстракций: размещается в слотах во всех постах */
  decor?: { note?: string; items: DecorItem[] } | null;
  logos: {
    draft?: boolean;
    note?: string;
    items: LogoItem[];
    rules: { clearSpace: string; minSize: { digitalPx: number; printMm: number }; donts: string[] };
  };
}

export interface ChangeEntry {
  ts: string;
  who: string;
  what: string;
  summary: string;
}

export const fetchBrand = () => api<BrandBundle>("/api/brand");
let revisions = new Map<string, string>();
let themes = new Map<string, AssetMeta["nativeTheme"]>();
export function rememberAsset(a: AssetMeta) { revisions.set(a.id, a.updatedAt); themes.set(a.id, a.nativeTheme); }
export async function fetchAssets() {
  const list = await api<AssetMeta[]>("/api/assets");
  themes = new Map(list.map(a => [a.id, a.nativeTheme]));
  revisions = new Map(list.map(a => [a.id, a.updatedAt]));
  return list;
}
export const fetchChanges = () => api<ChangeEntry[]>("/api/changelog?limit=30");

export const putFile = (name: string, content: unknown) =>
  api(`/api/brand/file/${name}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content }),
  });

export const patchAsset = (id: string, patch: Partial<AssetMeta>) =>
  api<AssetMeta>(`/api/assets/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });

/** Где лежат файлы бренда и библиотеки. В веб-версии (без сервера) они рядом с index.html. */
export const FILES = STATIC ? "./files" : "/files";
/** Файл ассета. В веб-версии загруженные в этом браузере картинки отдаются из памяти. */
export const localAssetUrl = (id: string, file: string) => (STATIC ? staticAssetFile(id, file) : null);
export function assetUrl(id: string, file = "preview.webp") {
  const v = revisions.get(id);
  return localAssetUrl(id, file) ?? `${FILES}/library/${id}/${file}${v && !STATIC ? `?v=${encodeURIComponent(v)}` : ""}`;
}
export function themedAssetUrl(id: string, color: string | undefined, preview=false) {
  return assetUrl(id, backgroundFile(themes.get(id), color ?? "dark", preview));
}
export function backgroundUrl(data: BackgroundPost, preview=false) {
  const id = data.backgroundAssetId;
  if (!id) return "";
  return assetUrl(id, backgroundFile(themes.get(id), data.autoBackground ? data.bgColor ?? "dark" : undefined, preview));
}
export const nativeThemeOf = (id?: string | null) => id ? themes.get(id) : undefined;
export const brandFileUrl = (rel: string) => `${FILES}/brand/${rel}`;
/** PNG логотипа: сервер растрирует SVG на лету, в веб-версии PNG собраны заранее. */
export const logoPngUrl = (id: string) => (STATIC ? `${FILES}/logo-png/${id}.png` : `/api/brand/logo/${id}/png`);
/** Веб-версия хаба без сервера (сборка npm run build:static) */
export { STATIC };

// ── Студия постов ─────────────────────────────────────────────────────────────
import type { PostData, Template } from "@gp/core";

export interface DraftDto {
  id: string;
  name: string;
  templateId: string;
  data: PostData;
  author: string;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  archivedBy: string | null;
}

export interface ExportDto {
  id: string;
  draftId: string | null;
  name: string;
  templateId: string;
  data: PostData;
  files: { name: string; size: number; format: string; lang: string }[];
  author: string;
  createdAt: string;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const fetchTemplates = () => api<Template[]>("/api/templates");
/** Все шаблоны, включая скрытые и архив (для раздела «Шаблоны») */
export const fetchAllTemplates = () => api<Template[]>("/api/templates?all=1");
export const fetchTemplate = (id: string) => api<Template>(`/api/templates/${id}`);
export const saveTemplate = (t: Template) => api<Template>(`/api/templates/${t.id}`, json("PUT", t));
export const duplicateTemplate = (id: string, body: { id?: string; title?: string } = {}) => api<Template>(`/api/templates/${id}/duplicate`, json("POST", body));
export const reorderTemplates = (ids: string[]) => api<{ ok: boolean }>("/api/templates/order", json("POST", { ids }));
export const fetchDrafts = () => afterDraftSave(() => api<DraftDto[]>("/api/drafts"));
export const fetchDraft = (id: string) => afterDraftSave(() => api<DraftDto>(`/api/drafts/${id}`), id);
export const fetchExports = () => api<ExportDto[]>("/api/exports");
export const createDraft = (templateId: string, data: PostData, name = "") =>
  api<DraftDto>("/api/drafts", json("POST", { templateId, data, name }));
export const saveDraft = (id: string, patch: { name?: string; templateId?: string; data?: PostData }) =>
  api<DraftDto>(`/api/drafts/${id}`, json("PUT", patch));
export const deleteExport = (id: string) => api(`/api/exports/${id}`, { method: "DELETE" });
export const deleteDraft = (id: string) => api(`/api/drafts/${id}`, { method: "DELETE" });
export const archiveDraft = (id: string) => api<DraftDto>(`/api/drafts/${id}/archive`, { method: "POST" });
export const restoreDraft = (id: string) => api<DraftDto>(`/api/drafts/${id}/restore`, { method: "POST" });
export const translateTexts = (items: string[], from: "ru" | "en") =>
  api<{ items: string[] }>("/api/translate", json("POST", { items, from }));

export async function uploadExport(
  meta: { draftId: string | null; name: string; templateId: string; data: PostData; fileMeta: Record<string, { format: string; lang: string }> },
  files: { name: string; blob: Blob }[],
) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify(meta));
  for (const f of files) fd.append("files", f.blob, f.name);
  return api<ExportDto>("/api/exports", { method: "POST", body: fd });
}

// ── Промпты ───────────────────────────────────────────────────────
import type { PromptCore, PromptDef } from "@gp/core";

export interface PromptVersion {
  version: number;
  updatedAt?: string;
  text: string;
  title?: string;
  negative?: string;
  /** Лучшая итоговая картинка версии (id ассета) */
  image?: string | null;
  /** Название версии и оценка 1..5 */
  name?: string | null;
  rating?: number | null;
}
export const fetchPrompts = () => api<{ core: PromptCore; items: PromptDef[] }>("/api/prompts");
export const savePromptApi = (id: string, p: Partial<PromptDef>) => api<PromptDef>(`/api/prompts/${id}`, json("PUT", p));
export const saveCoreApi = (c: Partial<PromptCore>) => api<PromptCore>("/api/prompts/core", json("PUT", c));
export const deletePromptApi = (id: string) => api(`/api/prompts/${id}`, { method: "DELETE" });
export const fetchPromptVersions = (id: string) => api<PromptVersion[]>(`/api/prompts/${id}/versions`);
export const setPromptVersionImage = (id: string, version: number, image: string | null) =>
  api<{ ok: true }>(`/api/prompts/${id}/versions/${version}/image`, json("PUT", { image }));
export const setPromptVersionMeta = (id: string, version: number, patch: { name?: string | null; rating?: number | null }) =>
  api<{ ok: true }>(`/api/prompts/${id}/versions/${version}/meta`, json("PUT", patch));

// ── Сессия (только облачная сборка) ──────────────────────────────────────────
export interface Profile {
  login: string;
  name: string;
  avatar: string | null;
  updatedAt?: string | null;
  title?: string;
  admin?: boolean;
}
export interface HubUser {
  login: string;
  name: string;
  title: string;
  note: string;
  disabled: boolean;
  source: "owner" | "secret" | "user";
  createdAt: string | null;
  createdBy: string | null;
}
export interface UserInput {
  login: string;
  name: string;
  title: string;
  note: string;
  password: string;
}
export const fetchUsers = () => api<HubUser[]>("/api/admin/users");
export const createUser = (input: UserInput) => api<HubUser>("/api/admin/users", json("POST", input));
export const updateUser = (login: string, patch: Partial<Omit<UserInput, "login">> & { disabled?: boolean }) =>
  api<HubUser>(`/api/admin/users/${encodeURIComponent(login)}`, json("PUT", patch));
export const deleteUser = (login: string) => api<{ ok: true }>(`/api/admin/users/${encodeURIComponent(login)}`, { method: "DELETE" });
export const changeMyPassword = (current: string, next: string) => api<{ ok: true }>("/api/me/password", json("PUT", { current, next }));
export const checkSession = async (): Promise<Profile | null> => {
  const res = await fetch("/api/me");
  return res.ok ? res.json() : null;
};
export const fetchMe = () => api<Profile>("/api/me");
export const fetchProfiles = () => api<Profile[]>("/api/profiles");
export const saveMe = (patch: { name?: string; avatar?: string | null }) =>
  api<Profile>("/api/me", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
export const sessionLogin = async (login: string, password: string) => {
  const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Не удалось войти");
  return body as { login: string };
};
export const sessionLogout = async () => {
  await fetch("/api/logout", { method: "POST" }).catch(() => {});
};

/** В облаке перевод есть только при заданном секрете OPENAI_API_KEY. */
export const translateReady = CLOUD
  ? fetch("/api/health").then((r) => r.json()).then((h) => !!h.translate).catch(() => false)
  : Promise.resolve(!STATIC);
