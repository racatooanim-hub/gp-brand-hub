import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {
  /* .env необязателен */
}

export const DIRS = {
  brand: path.join(ROOT, "brand"),
  formats: path.join(ROOT, "formats"),
  templates: path.join(ROOT, "templates"),
  prompts: path.join(ROOT, "prompts"),
  motion: path.join(ROOT, "motion"),
  assets: path.join(ROOT, "library", "assets"),
  trash: path.join(ROOT, "library", ".trash"),
  data: path.join(ROOT, "data"),
  exports: path.join(ROOT, "exports"),
  webDist: path.join(ROOT, "apps", "web", "dist"),
};

// Не используем общую переменную PORT: её выставляют среды запуска для порта интерфейса
export const PORT = Number(process.env.API_PORT) || 8787;
export const HOST = process.env.HOST || "127.0.0.1";

/** Безопасно склеивает путь, не давая выйти за пределы base. Возвращает null при попытке обхода. */
export function safeJoin(base: string, rel: string): string | null {
  const full = path.resolve(base, rel);
  const root = path.resolve(base);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

export async function readJson<T = unknown>(file: string): Promise<T> {
  return JSON.parse(await fs.promises.readFile(file, "utf8")) as T;
}

/**
 * JSON с отступами, где короткие массивы и плоские объекты остаются в одну строку,
 * чтобы файлы бренда читались и давали аккуратные диффы. Если сжатие что-то
 * испортило, возвращаем обычный вид.
 */
export function prettyJson(value: unknown): string {
  const plain = JSON.stringify(value, null, 2);
  const inline = (_m: string, inner: string) => inner.replace(/\s*\n\s*/g, " ");
  const compact = plain
    .replace(/\[\s*([^[\]{}]*?)\s*\]/g, (m, i) => (m.length < 160 ? `[${inline(m, i)}]` : m))
    .replace(/\{\s*("[^"{}[\]]*":\s*(?:"[^"]*"|[\d.eE+-]+|true|false|null)(?:,\s*"[^"{}[\]]*":\s*(?:"[^"]*"|[\d.eE+-]+|true|false|null))*)\s*\}/g,
      (m, i) => (m.length < 130 ? `{ ${inline(m, i)} }` : m));
  try {
    if (JSON.stringify(JSON.parse(compact)) === JSON.stringify(value)) return compact;
  } catch {
    /* упало, значит возвращаем обычный вид */
  }
  return plain;
}

/** Атомарная запись: во временный файл, затем переименование. */
export async function writeFileAtomic(file: string, content: string | Buffer): Promise<void> {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(tmp, content);
  await fs.promises.rename(tmp, file);
}

export const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8",
};
