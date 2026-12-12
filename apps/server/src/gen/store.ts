import fs from "node:fs";
import path from "node:path";
import { ASSET_CATEGORIES, type BrandTokens, type GenSettings, type PromptCore, type PromptDef } from "@gp/core";
import { DIRS, prettyJson, readJson, writeFileAtomic } from "../config";

const HISTORY = path.join(DIRS.prompts, ".history");
export const PROVIDER_IDS = ["openai", "gemini", "demo"];

export const readBrand = () => readJson<BrandTokens>(path.join(DIRS.brand, "brand.json"));

export async function readCore(): Promise<PromptCore> {
  return readJson<PromptCore>(path.join(DIRS.prompts, "core.json"));
}

export async function listPrompts(): Promise<PromptDef[]> {
  let names: string[] = [];
  try {
    names = (await fs.promises.readdir(DIRS.prompts)).filter((n) => n.endsWith(".json") && n !== "core.json" && n !== "translate.json");
  } catch {
    return [];
  }
  const out: PromptDef[] = [];
  for (const n of names) {
    try {
      const p = await readJson<PromptDef>(path.join(DIRS.prompts, n));
      if (p?.id && p.text) out.push(p);
    } catch (e) {
      console.warn(`Промпт ${n} не прочитан: ${(e as Error).message}`);
    }
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, "ru"));
}

export async function getPrompt(id: string): Promise<PromptDef | null> {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) return null;
  try {
    return await readJson<PromptDef>(path.join(DIRS.prompts, `${id}.json`));
  } catch {
    return null;
  }
}

async function archive(id: string, data: unknown, version: number | string) {
  await writeFileAtomic(path.join(HISTORY, `${id}@${version}.json`), prettyJson(data) + "\n");
}

export function validatePrompt(p: any): string | null {
  if (!p || typeof p !== "object") return "Промпт должен быть объектом";
  if (typeof p.title !== "string" || !p.title.trim()) return "Укажите название";
  if (typeof p.text !== "string" || !p.text.trim()) return "Текст промпта пустой";
  if (!ASSET_CATEGORIES.some((c) => c.id === p.purpose)) return "Неизвестное назначение (категория библиотеки)";
  if (!Array.isArray(p.models) || p.models.some((m: unknown) => !PROVIDER_IDS.includes(String(m)))) return "Неизвестная модель в списке";
  return null;
}

/** Сохраняет промпт. Если содержимое изменилось, версия растёт, а прошлая копия уходит в prompts/.history. */
export async function savePrompt(id: string, input: any): Promise<PromptDef> {
  const prev = await getPrompt(id);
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
    await archive(id, prev, prev.version);
    next.version = prev.version + 1;
    next.rating = null;
    next.versionName = null;
  } else if (prev?.image) {
    // Текст не менялся (оценка, заметки): версия та же, её картинка остаётся
    next.image = prev.image;
  }
  await writeFileAtomic(path.join(DIRS.prompts, `${id}.json`), prettyJson(next) + "\n");
  return next;
}

export async function saveCore(input: any): Promise<PromptCore> {
  const prev = await readCore();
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
    await archive("core", prev, prev.version);
    next.version = prev.version + 1;
    next.image = null;
    next.rating = null;
    next.versionName = null;
    next.updatedAt = new Date().toISOString();
    await writeFileAtomic(path.join(DIRS.prompts, "core.json"), prettyJson(next) + "\n");
  }
  return next;
}

export interface VersionInfo {
  version: number;
  updatedAt?: string;
  text: string;
  title?: string;
  negative?: string;
  image?: string | null;
  name?: string | null;
  rating?: number | null;
}

export async function listVersions(id: string): Promise<VersionInfo[]> {
  const out: VersionInfo[] = [];
  const pick = (v: any, version: number): VersionInfo => ({ version, updatedAt: v.updatedAt, text: v.text, title: v.title, negative: v.negative, image: v.image ?? null, name: v.versionName ?? null, rating: v.rating ?? null });
  const current = id === "core" ? await readCore().catch(() => null) : await getPrompt(id);
  if (current) out.push(pick(current, current.version));
  try {
    for (const n of await fs.promises.readdir(HISTORY)) {
      const m = n.match(/^(.+)@(\d+)\.json$/);
      if (!m || m[1] !== id) continue;
      out.push(pick(await readJson(path.join(HISTORY, n)), Number(m[2])));
    }
  } catch {
    /* истории ещё нет */
  }
  return out.sort((a, b) => b.version - a.version);
}

/** Прикрепить к версии промпта (или ядра) лучшую итоговую картинку. null убирает её. */
export async function setVersionImage(id: string, version: number, image: string | null): Promise<boolean> {
  if (id !== "core" && !/^[a-z0-9][a-z0-9-]*$/.test(id)) return false;
  const currentFile = path.join(DIRS.prompts, `${id}.json`);
  const current = await readJson<any>(currentFile).catch(() => null);
  const file = current?.version === version ? currentFile : path.join(HISTORY, `${id}@${version}.json`);
  const data = file === currentFile ? current : await readJson<any>(file).catch(() => null);
  if (!data) return false;
  data.image = image;
  await writeFileAtomic(file, prettyJson(data) + "\n");
  return true;
}

/** Название и оценка версии. Поле, которого нет в patch, не меняется. */
export async function setVersionMeta(id: string, version: number, patch: { name?: string | null; rating?: number | null }): Promise<boolean> {
  if (id !== "core" && !/^[a-z0-9][a-z0-9-]*$/.test(id)) return false;
  const currentFile = path.join(DIRS.prompts, `${id}.json`);
  const current = await readJson<any>(currentFile).catch(() => null);
  const file = current?.version === version ? currentFile : path.join(HISTORY, `${id}@${version}.json`);
  const data = file === currentFile ? current : await readJson<any>(file).catch(() => null);
  if (!data) return false;
  if ("name" in patch) data.versionName = (patch.name ?? "").trim().slice(0, 60) || null;
  if ("rating" in patch) data.rating = typeof patch.rating === "number" && patch.rating > 0 ? Math.min(5, Math.round(patch.rating)) : null;
  await writeFileAtomic(file, prettyJson(data) + "\n");
  return true;
}

export async function removePrompt(id: string): Promise<boolean> {
  const prev = await getPrompt(id);
  if (!prev) return false;
  await archive(id, prev, `deleted-${Date.now()}`);
  await fs.promises.rm(path.join(DIRS.prompts, `${id}.json`));
  return true;
}

// ── Настройки генерации ───────────────────────────────────────────────────────
const SETTINGS_FILE = path.join(DIRS.data, "generation-settings.json");

export const DEFAULT_SETTINGS: GenSettings = {
  defaultProvider: "openai",
  defaultMode: "draft",
  dailyLimit: 30,
  monthlyBudgetUsd: 20,
  prices: {
    openai: { draft: 0.02, final: 0.17 },
    gemini: { draft: 0.04, final: 0.04 },
    demo: { draft: 0, final: 0 },
  },
};

export async function readSettings(): Promise<GenSettings> {
  try {
    const s = await readJson<Partial<GenSettings>>(SETTINGS_FILE);
    return { ...DEFAULT_SETTINGS, ...s, prices: { ...DEFAULT_SETTINGS.prices, ...(s.prices ?? {}) } };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(input: any): Promise<GenSettings> {
  const cur = await readSettings();
  const num = (v: unknown, d: number) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : d);
  const prices = { ...cur.prices };
  for (const id of PROVIDER_IDS) {
    const p = input.prices?.[id];
    if (p) prices[id] = { draft: num(p.draft, cur.prices[id]?.draft ?? 0), final: num(p.final, cur.prices[id]?.final ?? 0) };
  }
  const next: GenSettings = {
    defaultProvider: PROVIDER_IDS.includes(input.defaultProvider) ? input.defaultProvider : cur.defaultProvider,
    defaultMode: input.defaultMode === "final" ? "final" : input.defaultMode === "draft" ? "draft" : cur.defaultMode,
    dailyLimit: Math.round(num(input.dailyLimit, cur.dailyLimit)),
    monthlyBudgetUsd: num(input.monthlyBudgetUsd, cur.monthlyBudgetUsd),
    prices,
  };
  await writeFileAtomic(SETTINGS_FILE, prettyJson(next) + "\n");
  return next;
}
