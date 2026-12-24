import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { createAsset, getAsset, listAssets, migrateInbox, patchAsset, readFormats, trashAsset } from "./assets";
import { brand } from "./brand";
import { readChanges, logChange } from "./changelog";
import { DIRS, HOST, MIME, PORT, safeJoin } from "./config";
import { emit, startWatcher, subscribe } from "./events";
import { sendExportFile, studio } from "./studio";
import { createUsersApi } from "./users";
import { db } from "./db";
import { templatesApi } from "./templates";
import { prompts } from "./prompts";
import { cleanVideoTmp, video } from "./video";

export const DEFAULT_USER = "local";
const app = new Hono<{ Variables: { user: string } }>();

app.use("/api/*", async (c, next) => {
  const dev = c.req.header("x-dev-user")?.trim() ?? "";
  c.set("user", /^[\w.-]{1,40}$/.test(dev) ? dev : DEFAULT_USER);
  await next();
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: err.message || "Внутренняя ошибка сервера" }, 500);
});

app.get("/api/health", (c) => c.json({ ok: true, version: "0.1.0" }));

// ── Живое обновление ──────────────────────────────────────────────────────────
app.get("/api/events", (c) =>
  streamSSE(c, async (stream) => {
    const off = subscribe((topic, file) => {
      void stream.writeSSE({ event: "change", data: JSON.stringify({ topic, file }) });
    });
    stream.onAbort(off);
    await stream.writeSSE({ event: "hello", data: "{}" });
    while (!stream.aborted) {
      await stream.sleep(15000);
      await stream.writeSSE({ event: "ping", data: "1" });
    }
  }),
);

// ── Бренд ─────────────────────────────────────────────────────────────────────
app.route("/api/brand", brand);
app.get("/api/formats", async (c) => c.json(await readFormats()));
app.get("/api/changelog", async (c) => c.json(await readChanges(Number(c.req.query("limit")) || 50)));

app.route("/api", templatesApi);
app.route("/api", studio);
app.route("/api", createUsersApi(db, emit));
app.route("/api/video", video);
app.route("/api", prompts);

// ── Ассеты ────────────────────────────────────────────────────────────────────
app.get("/api/assets", async (c) => c.json(await listAssets()));

app.get("/api/assets/:id", async (c) => {
  const meta = await getAsset(c.req.param("id"));
  return meta ? c.json(meta) : c.json({ error: "Ассет не найден" }, 404);
});

app.post("/api/assets", async (c) => {
  const form = await c.req.parseBody({ all: true });
  const raw = form["files"];
  const files = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((f): f is File => f instanceof File);
  if (files.length === 0) return c.json({ error: "Не передано ни одного файла" }, 400);

  const target = String(form["replaceId"] ?? "");
  const previous = target ? await getAsset(target) : null;
  if (target && !previous) return c.json({ error: "Ассет не найден" }, 404);
  if (previous && files.length !== 1) return c.json({ error: "Выберите один файл" }, 400);
  const category = typeof form["category"] === "string" ? form["category"] : undefined;
  const author = typeof form["author"] === "string" ? form["author"] : "";
  const created = [];
  const failed: { name: string; error: string }[] = [];
  for (const file of files) {
    try {
      const meta = await createAsset({
        buf: Buffer.from(await file.arrayBuffer()),
        filename: file.name,
        category,
        author,
        status: "approved",
      }, previous ?? undefined);
      created.push(meta);
    } catch (e) {
      failed.push({ name: file.name, error: `Не удалось обработать картинку: ${(e as Error).message}` });
    }
  }
  if (previous && created.length) await logChange("assets", "Заменено: " + previous.name);
  else if (created.length) await logChange("assets", `Загружено: ${created.map((m) => m.name).join(", ")}`);
  return c.json({ created, failed }, created.length ? 201 : 400);
});

app.patch("/api/assets/:id", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const before = await getAsset(c.req.param("id"));
  const meta = await patchAsset(c.req.param("id"), body);
  if (!meta || !before) return c.json({ error: "Ассет не найден" }, 404);
  if (before.status !== meta.status) {
    await logChange("assets", `«${meta.name}»: статус ${before.status} → ${meta.status}`);
  }
  return c.json(meta);
});

app.delete("/api/assets/:id", async (c) => {
  const meta = await getAsset(c.req.param("id"));
  if (!meta) return c.json({ error: "Ассет не найден" }, 404);
  await trashAsset(meta.id);
  await logChange("assets", `«${meta.name}» перенесён в корзину (library/.trash)`);
  return c.json({ ok: true });
});

// ── Раздача файлов бренда и библиотеки ────────────────────────────────────────
async function sendFile(c: any, base: string, rel: string) {
  const full = safeJoin(base, decodeURIComponent(rel));
  if (!full) return c.json({ error: "Недопустимый путь" }, 400);
  try {
    const stat = await fs.promises.stat(full);
    if (!stat.isFile()) return c.notFound();
    const body = await fs.promises.readFile(full);
    return c.body(body, 200, {
      "Content-Type": MIME[path.extname(full).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": base === DIRS.assets && c.req.query("v") ? "private, max-age=31536000, immutable" : "no-cache",
    });
  } catch {
    return c.notFound();
  }
}

app.get("/files/brand/*", (c) => sendFile(c, DIRS.brand, c.req.path.replace(/^\/files\/brand\//, "")));
app.get("/files/library/*", (c) => sendFile(c, DIRS.assets, c.req.path.replace(/^\/files\/library\//, "")));

app.get("/files/exports/*", (c) => sendExportFile(c.req.path.replace(/^\/files\/exports\//, "")));

// ── Собранный интерфейс (npm start) ───────────────────────────────────────────
if (fs.existsSync(path.join(DIRS.webDist, "index.html"))) {
  app.get("*", async (c) => {
    const rel = c.req.path === "/" ? "index.html" : c.req.path.slice(1);
    const full = safeJoin(DIRS.webDist, rel);
    if (full && fs.existsSync(full) && fs.statSync(full).isFile()) return sendFile(c, DIRS.webDist, rel);
    return sendFile(c, DIRS.webDist, "index.html");
  });
}

void migrateInbox().then((n) => n && console.log(`Ассетов без статуса «Входящие»: ${n}`));
void cleanVideoTmp();
startWatcher();
serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
  console.log(`GP Brand Hub: API на http://${info.address}:${info.port}`);
});
