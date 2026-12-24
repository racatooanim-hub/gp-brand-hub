// Облачная версия хаба: один Worker перед статикой (assets), D1 и для данных, и для файлов.
// Всё /api/*, /files/* и /seed/* проходит через воркер (run_worker_first в wrangler.jsonc):
// сначала вход (cookie gpbh_session), потом роуты. Остальное отдаёт статика.
import { Hono } from "hono";
import { figmaKey, figmaUser, sessionUser, signSession, sessionCookie, clearCookie, sameSecret, users, isOwner, checkUserPassword, blockedMinutes, recordFail, clearFails, type AuthEnv } from "./auth";
import { usersApi } from "./routes-users";
import type { Profile, UserDoc } from "../../accounts";
import { ensureSchema, ensureSeed, getDoc, listDocs, fetchSeed, importSeed, type Env } from "./store";
import { serveFile } from "./files";
import { readChanges, logChange } from "./changelog";
import { brand } from "./routes-brand";
import { templatesApi } from "./routes-templates";
import { prompts } from "./routes-prompts";
import { assetsApi } from "./routes-assets";
import { studio, sendExportFile } from "./routes-studio";

export interface CloudEnv extends Env, AuthEnv {
  OPENAI_API_KEY?: string;
  OPENAI_TEXT_MODEL?: string;
}

type Ctx = { Bindings: CloudEnv; Variables: { user: string } };

const app = new Hono<Ctx>();
const json = (c: any, obj: unknown, status = 200) => c.json(obj, status);
const NO_SERVER = "В облачной версии это недоступно";

// ── Вход ──────────────────────────────────────────────────────────────────────
app.post("/api/login", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const list = users(c.env);
  if (!c.env.SESSION_SECRET) return json(c, { error: "На сервере не задан секрет SESSION_SECRET" }, 503);
  await ensureSchema(c.env);
  const given = String(body.login ?? "").trim();
  const pass = String(body.password ?? "").trim();
  const wait = await blockedMinutes(c.env, given);
  if (wait > 0) return json(c, { error: `Слишком много попыток, попробуйте через ${wait} мин` }, 429);
  let login = "";
  let sv: number | undefined;
  for (const u of list) {
    const loginOk = await sameSecret(given, u.login);
    const passOk = await sameSecret(pass, u.password);
    if (loginOk && passOk) login = u.login;
  }
  const doc = await getDoc<UserDoc>(c.env, "user", given.toLowerCase());
  const passOk = await checkUserPassword(doc, pass);
  if (!login && doc && passOk && !doc.disabled) {
    login = doc.login;
    sv = doc.sv;
  }
  if (!login) {
    if (!list.length && !(await listDocs(c.env, "user")).length) return json(c, { error: "На сервере не заданы секреты HUB_LOGIN и HUB_PASSWORD" }, 503);
    await recordFail(c.env, given);
    await new Promise((r) => setTimeout(r, 1000));
    return json(c, { error: "Неверный логин или пароль" }, 401);
  }
  await clearFails(c.env, given);
  const token = await signSession(c.env, login, Date.now() + 30 * 864e5, sv);
  return c.json({ ok: true, login }, 200, { "Set-Cookie": sessionCookie(token) });
});

app.post("/api/logout", (c) => c.json({ ok: true }, 200, { "Set-Cookie": clearCookie }));

app.get("/api/me", async (c) => {
  const user = await sessionUser(c.req.raw, c.env);
  if (!user) return c.json({ error: "unauthorized" }, 401);
  await ensureSchema(c.env);
  const p = await getDoc<Profile>(c.env, "profile", user);
  const doc = await getDoc<UserDoc>(c.env, "user", user);
  return c.json({ login: user, name: p?.name || doc?.name || user, avatar: p?.avatar ?? null, title: doc?.title ?? "", admin: isOwner(c.env, user) });
});

// ── Всё остальное под сессией ─────────────────────────────────────────────────
app.use("*", async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (!path.startsWith("/api/") && !path.startsWith("/files/") && !path.startsWith("/seed/")) return next();
  const readable = /^\/(?:api\/(?:brand|assets|templates|drafts|brand\/logo\/[\w-]+\/png)|files\/(?:library\/[\w-]+\/(?:image\.webp|alternate\.webp|original\.svg|alternate\.svg)|brand\/(?:fonts|logos)\/[-\w.]+\.(?:ttf|woff2?|svg|png)))$/;
  const plugin = readable.test(path) && (c.req.method === "OPTIONS" ||
    (c.req.method === "GET" && c.req.header("Authorization")?.startsWith("Bearer ")));
  if (plugin) {
    c.header("Access-Control-Allow-Origin", "*");
    c.header("Access-Control-Allow-Headers", "Authorization");
    c.header("Access-Control-Allow-Methods", "GET");
    if (c.req.method === "OPTIONS") return c.body(null, 204);
    c.header("Cache-Control", "private, no-store");
  }
  const user = plugin ? await figmaUser(c.env, c.req.header("Authorization")!.slice(7))
    : await sessionUser(c.req.raw, c.env);
  if (!user) return c.json({ error: "Нужно войти" }, 401);
  c.set("user", user);
  // Ленивая схема: /files тоже читает D1 (загруженные файлы)
  if (path.startsWith("/api/") || path.startsWith("/seed/") || path.startsWith("/files/")) {
    await ensureSchema(c.env);
    if (!path.startsWith("/files/")) await ensureSeed(c.env);
  }
  await next();
  if (plugin) {
    c.header("Access-Control-Allow-Origin", "*");
    c.header("Cache-Control", "private, no-store");
  }
});

app.post("/api/figma/key", async c => {
  c.header("Cache-Control", "private, no-store");
  return c.json({ key: await figmaKey(c.env, c.get("user")) });
});

app.get("/api/health", (c) => c.json({ ok: true }));
app.get("/api/formats", async (c) => c.json((await getDoc<{ items: unknown[] }>(c.env, "brand", "formats"))?.items ?? []));
app.get("/api/changelog", async (c) => c.json(await readChanges(c.env, Number(c.req.query("limit")) || 50)));

// Событий и видео в облаке нет
app.get("/api/events", (c) => c.json({ error: NO_SERVER }, 404));
app.all("/api/video/*", (c) => c.json({ error: NO_SERVER }, 503));
app.all("/api/video", (c) => c.json({ error: NO_SERVER }, 503));

/** Переимпорт выбранных разделов из снимка сборки (для обновления шаблонов/бренда из git). */
app.post("/api/admin/reseed", async (c) => {
  if (!isOwner(c.env, c.get("user"))) return c.json({ error: "Только для владельца" }, 403);
  const body = await c.req.json().catch(() => ({}));
  const allowed = new Set(["templates", "brand", "prompts", "assets"]);
  const kinds = (Array.isArray(body.kinds) ? body.kinds : []).filter((k: string) => allowed.has(k));
  if (!kinds.length) return c.json({ error: "Укажите kinds: templates, brand, prompts, assets" }, 400);
  const snap = await fetchSeed(c.env);
  const kindOf: Record<string, string[]> = {
    templates: ["template"],
    brand: ["brand"],
    prompts: ["prompt", "phist"],
    assets: ["asset"],
  };
  for (const k of kinds) for (const kind of kindOf[k]) await c.env.DB.prepare("DELETE FROM docs WHERE kind = ?").bind(kind).run();
  await importSeed(c.env, snap, new Set(kinds));
  await logChange(c.env, "admin", `Переимпорт из сборки: ${kinds.join(", ")}`, c.get("user"));
  return c.json({ ok: true, kinds });
});

app.route("/api/brand", brand);
app.route("/api", templatesApi);
app.route("/api", prompts);
app.route("/api", assetsApi);
app.route("/api", studio);
app.route("/api", usersApi);

app.get("/files/exports/*", (c) => sendExportFile(c.env, c.req.path.replace(/^\/files\/exports\//, "")));
app.get("/files/*", (c) => serveFile(c.req.raw, c.env));

// Сид-файлы по прямому пути (после входа): /seed/* → статика
app.get("/seed/*", (c) => c.env.ASSETS.fetch(c.req.raw));

// Остальное — статическая сборка
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
