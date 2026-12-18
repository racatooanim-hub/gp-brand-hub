// Отдача файлов: сначала D1 (загруженное пользователями), затем файлы сборки (/seed/files/…).
import { fileStore, type Env } from "./store";

export const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  webm: "video/webm",
  json: "application/json; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf",
};

const ext = (p: string) => p.split(".").pop()?.toLowerCase() ?? "";

/** Защита от выхода за пределы префикса. */
export function safeRel(rel: string): string | null {
  try {
    rel = decodeURIComponent(rel);
  } catch {
    return null;
  }
  if (!rel || rel.includes("..") || rel.includes("\\") || rel.startsWith("/")) return null;
  return rel;
}

async function assetsFile(env: Env, path: string): Promise<Response | null> {
  const res = await env.ASSETS.fetch(`http://assets/${path}`);
  return res.ok ? res : null;
}

function cacheHeaders(url: URL, isJson: boolean): string {
  // Картинки библиотеки меняются редко; при ?v= (версия) можно кэшировать надолго
  if (isJson) return "no-store";
  return url.searchParams.has("v") ? "private, max-age=31536000, immutable" : "no-cache";
}

/** GET /files/*: D1 → сборка. kind-префикс: library/<id>/<file>, brand/<rel>, exports/<id>/<name>. */
export async function serveFile(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const rel = safeRel(url.pathname.replace(/^\/files\//, ""));
  if (!rel) return new Response("Недопустимый путь", { status: 400 });

  const obj = await fileStore.get(env, rel);
  if (obj) {
    return new Response(obj.bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": obj.mime || (MIME[ext(rel)] ?? "application/octet-stream"),
        "Cache-Control": cacheHeaders(url, ext(rel) === "json"),
      },
    });
  }
  const res = await assetsFile(env, `seed/files/${rel}`);
  if (!res) return new Response("Not found", { status: 404 });
  const headers = new Headers(res.headers);
  headers.set("Content-Type", MIME[ext(rel)] ?? headers.get("Content-Type") ?? "application/octet-stream");
  headers.set("Cache-Control", cacheHeaders(url, ext(rel) === "json"));
  return new Response(res.body, { status: 200, headers });
}

export async function putFile(env: Env, key: string, body: ArrayBuffer | Uint8Array | string, contentType?: string): Promise<void> {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  await fileStore.put(env, key, bytes, contentType ?? "application/octet-stream");
}
