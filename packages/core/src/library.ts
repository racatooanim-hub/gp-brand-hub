/** Общие типы библиотеки ассетов и форматов. Используются и сервером, и интерфейсом. */

export const ASSET_CATEGORIES = [
  { id: "logos", label: "Логотипы" },
  { id: "backgrounds", label: "Фоны" },
  { id: "3d", label: "3D-объекты" },
  { id: "abstract", label: "Абстрактные элементы" },
  { id: "icons", label: "Иконки" },
  { id: "patterns", label: "Паттерны" },
  { id: "photos", label: "Фото" },
  { id: "ui-photos", label: "Фото интерфейса" },
  { id: "sounds", label: "Звуки" },
  { id: "sources", label: "Исходники шаблонов" },
] as const;

export type AssetCategory = (typeof ASSET_CATEGORIES)[number]["id"];

/** Одобрения нет: арт-лид сама ведёт библиотеку. «approved» значит «в работе», id оставлен для совместимости с файлами. */
export const ASSET_STATUSES = [
  { id: "approved", label: "В работе" },
  { id: "archived", label: "Архив" },
] as const;

export type AssetStatus = (typeof ASSET_STATUSES)[number]["id"];

export interface AssetSource {
  type: "uploaded" | "generated" | "legacy";
  /** Для сгенерированных: промпт, модель, референсы */
  prompt?: string;
  model?: string;
  origin?: string;
  /** Для сгенерированных: какой промпт и какой его версией сделано */
  promptId?: string;
  promptVersion?: number;
  generationId?: string;
}

export type BackgroundTheme = "dark" | "light";

export function backgroundFile(native: BackgroundTheme | undefined, target: string | undefined, preview=false) {
  const alternate = native && (target === "light" || target === "dark") && target !== native;
  if (preview) return alternate ? "alternate-preview.webp" : "preview.webp";
  return alternate ? "alternate.webp" : "image.webp";
}

export type LogoMask = "behind" | "over" | "inside" | "cutout";

export interface AssetMeta {
  nativeTheme?: BackgroundTheme;
  logoPlacement?: { scale: number; dx: number; dy: number; logoMask?: LogoMask; opacity?: number };
  id: string;
  name: string;
  category: AssetCategory;
  status: AssetStatus;
  tags: string[];
  /** id форматов из formats.json, для которых ассет подходит */
  formats: string[];
  /** Безопасная зона под текст: доли от размера картинки (0..1) */
  safeZone?: { x: number; y: number; w: number; h: number } | null;
  author: string;
  createdAt: string;
  updatedAt: string;
  source: AssetSource;
  original: string;
  width: number;
  height: number;
  hasAlpha: boolean;
  /** Преобладающий цвет, HEX */
  dominant: string;
  bytes: number;
}

export function replacedAsset(previous: AssetMeta, image: AssetMeta): AssetMeta {
  return {
    ...previous, nativeTheme: image.nativeTheme, logoPlacement: image.logoPlacement, width: image.width, height: image.height, bytes: image.bytes,
    original: image.original, dominant: image.dominant, hasAlpha: image.hasAlpha,
    updatedAt: image.updatedAt, source: { ...previous.source, ...image.source },
  };
}

export interface FormatItem {
  id: string;
  title: string;
  use: string;
  width: number | null;
  height: number | null;
  exportScale?: number;
  safe: { top: number; right: number; bottom: number; left: number } | null;
  minFont: number | null;
  video: { minSec: number; maxSec: number } | null;
  platformUi: string;
  verify?: boolean;
  layoutClass?: string;
}

/** Какие форматы подходят картинке по пропорциям (допуск 12%). */
export function formatsForSize(width: number, height: number, formats: FormatItem[]): string[] {
  if (!width || !height) return [];
  const ratio = width / height;
  return formats
    .filter((f) => f.width && f.height)
    .filter((f) => Math.abs(ratio / (f.width! / f.height!) - 1) <= 0.12)
    .map((f) => f.id);
}
