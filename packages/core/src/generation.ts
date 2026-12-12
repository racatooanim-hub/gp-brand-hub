import type { BrandTokens } from "./tokens";

/** Стилевое ядро бренда: подставляется во все промпты генерации. */
export interface PromptCore {
  version: number;
  title?: string;
  note?: string;
  text: string;
  negative: string;
  /** Что добавить, когда сцена адаптируется под другой формат */
  adapt: string;
  /** Как объяснить модели референсы. Переменная {refs_count} */
  refs: string;
  /** Подсказки формата по классу раскладки: square, tall, wide, banner */
  formatHints: Record<string, string>;
  /** Лучшая итоговая картинка этой версии (id ассета в библиотеке) */
  image?: string | null;
  /** Название версии и её оценка (0..5): относятся к версии, новая версия начинается без них */
  versionName?: string | null;
  rating?: number | null;
  updatedAt?: string;
}

export interface PromptDef {
  id: string;
  title: string;
  /** Категория библиотеки, куда попадёт результат (backgrounds, 3d, icons) */
  purpose: string;
  /** Какие провайдеры подходят: openai, gemini */
  models: string[];
  /** Нужен ли прозрачный фон */
  transparent?: boolean;
  /** Текст с переменными: {subject}, {format_hint}, {brand.colors.primary} */
  text: string;
  defaultSubject?: string;
  notes?: string;
  /** Оценка текущей версии (0..5) */
  rating?: number | null;
  /** Название текущей версии */
  versionName?: string | null;
  version: number;
  updatedAt?: string;
  /** Лучшая итоговая картинка этой версии (id ассета в библиотеке) */
  image?: string | null;
}

export interface PromptPart {
  label: string;
  text: string;
}

export interface BuiltPrompt {
  text: string;
  parts: PromptPart[];
  /** Переменные, которых нет в токенах (остаются в тексте как есть) */
  missing: string[];
}

function flatten(obj: unknown, prefix: string, out: Record<string, string>) {
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else if (typeof obj === "string" || typeof obj === "number" || typeof obj === "boolean") {
    out[prefix] = String(obj);
  }
}

export function brandVars(brand: BrandTokens): Record<string, string> {
  const out: Record<string, string> = {};
  flatten(brand, "brand", out);
  return out;
}

export function interpolate(text: string, vars: Record<string, string>, missing?: string[]): string {
  return text.replace(/\{([a-zA-Z_][\w.]*)\}/g, (m, key: string) => {
    if (key in vars) return vars[key];
    missing?.push(key);
    return m;
  });
}

export interface BuildPromptInput {
  brand: BrandTokens;
  core: PromptCore;
  prompt: PromptDef;
  subject: string;
  /** Класс раскладки формата: square, tall, wide, banner */
  layoutClass: string;
  refsCount?: number;
  /** Адаптация готовой сцены под другой формат */
  adapt?: boolean;
}

/** Собирает итоговый текст: ядро бренда, промпт, подсказка формата, запрос пользователя, референсы, запреты. */
export function buildPrompt(i: BuildPromptInput): BuiltPrompt {
  const missing: string[] = [];
  const subject = i.subject.trim() || i.prompt.defaultSubject?.trim() || "";
  const hint = i.core.formatHints[i.layoutClass] ?? i.core.formatHints.square ?? "";
  const vars: Record<string, string> = {
    ...brandVars(i.brand),
    subject,
    format_hint: hint,
    refs_count: String(i.refsCount ?? 0),
  };
  const parts: PromptPart[] = [];
  parts.push({ label: "Стилевое ядро", text: interpolate(i.core.text, vars, missing) });

  let body = i.prompt.text;
  if (!/\{subject\}/.test(body) && subject) body += " {subject}";
  if (!/\{format_hint\}/.test(body) && hint) body += " {format_hint}";
  parts.push({ label: `Промпт «${i.prompt.title}»`, text: interpolate(body, vars, missing) });

  if (i.adapt) parts.push({ label: "Адаптация под формат", text: interpolate(i.core.adapt, vars, missing) });
  if ((i.refsCount ?? 0) > 0) parts.push({ label: "Референсы", text: interpolate(i.core.refs, vars, missing) });
  if (i.core.negative.trim()) parts.push({ label: "Запреты", text: interpolate(i.core.negative, vars, missing) });

  const text = parts.map((p) => p.text.trim()).filter(Boolean).join("\n\n");
  return { text, parts, missing: [...new Set(missing)] };
}

// ── Провайдеры, журнал и лимиты ──────────────────────────────────────────────

export type GenMode = "draft" | "final";

export interface ProviderInfo {
  id: string;
  label: string;
  available: boolean;
  /** Что не так, если провайдер недоступен */
  reason?: string;
  model: string;
  supportsRefs: boolean;
  supportsTransparent: boolean;
}

export interface GenSettings {
  defaultProvider: string;
  defaultMode: GenMode;
  dailyLimit: number;
  monthlyBudgetUsd: number;
  /** Оценка стоимости одной картинки, USD. Поправьте по своему тарифу */
  prices: Record<string, { draft: number; final: number }>;
}

export interface GenUsage {
  today: number;
  month: number;
  spentToday: number;
  spentMonth: number;
  dailyLimit: number;
  monthlyBudgetUsd: number;
}

export interface GenerationDto {
  id: string;
  createdAt: string;
  author: string;
  provider: string;
  model: string;
  promptId: string;
  promptVersion: number;
  mode: GenMode;
  subject: string;
  formatIds: string[];
  prompt: string;
  refs: string[];
  status: "running" | "ok" | "error";
  error: string;
  costUsd: number;
  assetIds: string[];
}
