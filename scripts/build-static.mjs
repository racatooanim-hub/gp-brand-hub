// Веб-версия хаба без сервера: сборка интерфейса + зашифрованный снимок данных + зашифрованные файлы → один ZIP.
// Запуск: npm run build:static — скрипт сам поднимает API на свободном порте, снимает данные и гасит его.
// Результат: build/web-static/ и build/gp-brand-hub-web.zip (для хостинга GamePush и любого статического хостинга).
// Для Cloudflare Pages: npm run build:cf (= build:static --no-zip), каталог вывода build/web-static.
//
// Вход: логины и пароли берутся из static-users.json в корне проекта (в архив он не попадает),
// либо из переменной окружения STATIC_USERS (JSON: {"users":[{"login":"...","password":"..."}]}).
// Файл имеет приоритет. Если ни того ни другого нет и сборка идёт в CI/Cloudflare — ошибка.
// Каждая сборка шифрует данные новым ключом AES-256-GCM; для каждого пользователя этот ключ
// зашифрован его паролем (PBKDF2-SHA256) и лежит в auth.json. Без пароля данные и картинки не прочитать.
// Убрали человека из списка → пересоберите и загрузите новую версию: его старый пароль перестанет подходить.
import { execSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "build", "web-static");
const USERS_FILE = path.join(ROOT, "static-users.json");
const ITER = 600_000;

const get = (api) => async (p, kind = "json") => {
  const res = await fetch(api + p).catch(() => {
    throw new Error(`API хаба не отвечает на ${api}.`);
  });
  if (!res.ok) throw new Error(`${p}: ошибка ${res.status}`);
  return kind === "json" ? res.json() : Buffer.from(await res.arrayBuffer());
};

function copyDir(src, dst, skip = () => false) {
  let n = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (e.name.startsWith(".") || skip(e.name)) continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) n += copyDir(s, d, skip);
    else {
      fs.mkdirSync(dst, { recursive: true });
      fs.copyFileSync(s, d);
      n++;
    }
  }
  return n;
}

function walkFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

// ── Пользователи ──────────────────────────────────────────────────────────────
function parseUsers(raw, source) {
  const { users } = JSON.parse(raw);
  if (!Array.isArray(users) || !users.length) throw new Error(`${source}: список users пуст.`);
  const seen = new Set();
  for (const u of users) {
    const login = String(u.login ?? "").trim().toLowerCase();
    if (!login) throw new Error(`${source}: у пользователя нет логина.`);
    if (seen.has(login)) throw new Error(`${source}: логин «${u.login}» повторяется.`);
    if (String(u.password ?? "").length < 8) throw new Error(`${source}: пароль «${u.login}» короче 8 символов.`);
    seen.add(login);
  }
  return users;
}

function loadUsers() {
  if (fs.existsSync(USERS_FILE)) return parseUsers(fs.readFileSync(USERS_FILE, "utf8"), USERS_FILE);
  if (process.env.STATIC_USERS) return parseUsers(process.env.STATIC_USERS, "STATIC_USERS");
  if (process.env.CI || process.env.CF_PAGES) {
    throw new Error(
      'Нет списка пользователей веб-версии. Задайте переменную окружения STATIC_USERS ' +
        'в настройках сборки (JSON: {"users":[{"login":"...","password":"..."}]}).',
    );
  }
  const first = { users: [{ login: "admin", password: crypto.randomBytes(12).toString("base64url") }] };
  fs.writeFileSync(USERS_FILE, JSON.stringify(first, null, 2) + "\n");
  console.log(`   Создан ${path.basename(USERS_FILE)} с пользователем admin: пароль смотрите в этом файле.`);
  return first.users;
}

// ── Временный API-сервер для снимка ───────────────────────────────────────────
function freePort() {
  return new Promise((res, rej) => {
    const srv = net.createServer();
    srv.once("error", rej);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

async function startApi() {
  const port = await freePort();
  const api = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs"), path.join("apps", "server", "src", "index.ts")], {
    cwd: ROOT,
    env: { ...process.env, API_PORT: String(port) },
    stdio: ["ignore", "inherit", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((res) => child.once("exit", (code) => res(code)));
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const code = await Promise.race([exited, fetch(`${api}/api/brand`).then((r) => (r.ok ? "ok" : "retry")).catch(() => "retry"), sleep(500).then(() => "tick")]);
    if (code === "ok") return { api, stop: () => child.kill() };
    if (typeof code === "number") throw new Error(`API-сервер завершился с кодом ${code}.\n${stderr}`);
  }
  child.kill();
  throw new Error(`API-сервер не ответил за 90 с.\n${stderr}`);
}
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// ── Шифрование ────────────────────────────────────────────────────────────────
const KEY = crypto.randomBytes(32);
const MAGIC = Buffer.from("GPE1");
function seal(buf, key = KEY) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  return Buffer.concat([MAGIC, iv, c.update(buf), c.final(), c.getAuthTag()]);
}
function wrapFor(user) {
  const salt = crypto.randomBytes(16);
  const kek = crypto.pbkdf2Sync(String(user.password), salt, ITER, 32, "sha256");
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", kek, iv);
  const wrapped = Buffer.concat([c.update(KEY), c.final(), c.getAuthTag()]);
  const id = crypto.createHash("sha256").update("gpbh-login:" + String(user.login).trim().toLowerCase()).digest("hex");
  return { id, salt: salt.toString("base64"), iv: iv.toString("base64"), key: wrapped.toString("base64") };
}

const users = loadUsers();

console.log("1/5 Сборка интерфейса (vite --mode static)…");
execSync("npx vite build --mode static", { cwd: path.join(ROOT, "apps", "web"), stdio: "inherit", shell: process.platform === "win32" });
fs.copyFileSync(path.join(ROOT, "scripts", "static-sw.js"), path.join(OUT, "sw.js"));
fs.copyFileSync(path.join(ROOT, "scripts", "static-headers"), path.join(OUT, "_headers"));

console.log("2/5 Снимок данных из API…");
const server = await startApi();
const api = get(server.api);
let brand, assets, templates, prompts, versions;
try {
  [brand, assets, templates, prompts] = await Promise.all([
    api("/api/brand"),
    api("/api/assets"),
    api("/api/templates?all=1"),
    api("/api/prompts"),
  ]);
  versions = {};
  for (const id of ["core", ...prompts.items.map((p) => p.id)]) versions[id] = await api(`/api/prompts/${id}/versions`).catch(() => []);
  const snapshot = { builtAt: new Date().toISOString(), brand, assets, templates, prompts, versions };
  fs.writeFileSync(path.join(OUT, "data.bin"), seal(Buffer.from(JSON.stringify(snapshot))));

  console.log("3/5 Файлы бренда и библиотеки…");
  const files = path.join(OUT, "files");
  let count = copyDir(path.join(ROOT, "brand"), path.join(files, "brand"));
  for (const a of assets) {
    const dir = path.join(ROOT, "library", "assets", a.id);
    if (fs.existsSync(dir)) count += copyDir(dir, path.join(files, "library", a.id), (n) => n === "meta.json");
  }
  for (const l of brand.logos.items) {
    if (!l.file) continue;
    fs.mkdirSync(path.join(files, "logo-png"), { recursive: true });
    fs.writeFileSync(path.join(files, "logo-png", `${l.id}.png`), await api(`/api/brand/logo/${l.id}/png`, "bin"));
    count++;
  }
  console.log(`   файлов: ${count}, ассетов: ${assets.length}, шаблонов: ${templates.length}`);

  console.log(`4/5 Шифрование (пользователей: ${users.length})…`);
  for (const f of walkFiles(files)) fs.writeFileSync(f, seal(fs.readFileSync(f)));
  fs.writeFileSync(path.join(OUT, "auth.json"), JSON.stringify({ v: 1, iter: ITER, users: users.map(wrapFor) }));
} finally {
  server.stop();
}

if (process.argv.includes("--no-zip")) {
  console.log(`Готово без архива: ${OUT}`);
  process.exit(0);
}
console.log("5/5 ZIP…");
const entries = {};
for (const full of walkFiles(OUT)) entries[path.relative(OUT, full).replace(/\\/g, "/")] = new Uint8Array(fs.readFileSync(full));
const zip = zipSync(entries, { level: 6 });
fs.mkdirSync(path.join(ROOT, "build"), { recursive: true });
const zipPath = path.join(ROOT, "build", "gp-brand-hub-web.zip");
fs.writeFileSync(zipPath, zip);
console.log(`Готово: ${zipPath} (${(zip.length / 1048576).toFixed(1)} МБ)`);
