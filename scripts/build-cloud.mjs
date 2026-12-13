// Облачная сборка для Cloudflare Workers Builds: интерфейс + сид-данные + файлы бренда/библиотеки.
// Запуск: npm run build:cloud. Результат: build/cloud/ (assets для воркера):
//   index.html + assets/ — приложение;
//   seed/snapshot.json — снимок данных (как у build:static, без шифрования);
//   seed/files/{brand,library}/… — файлы бренда и библиотеки открыто;
//   _headers — правила кэша для Cloudflare.
// Скрипт сам поднимает API на свободном порте для снимка, как build-static.mjs.
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "build", "cloud");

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

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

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

console.log("1/4 Сборка интерфейса (vite --mode cloud)…");
execSync("npx vite build --mode cloud", { cwd: path.join(ROOT, "apps", "web"), stdio: "inherit", shell: process.platform === "win32" });
fs.mkdirSync(path.join(OUT, "seed", "files"), { recursive: true });
fs.copyFileSync(path.join(ROOT, "scripts", "cloud-headers"), path.join(OUT, "_headers"));

console.log("2/4 Снимок данных из API…");
const server = await startApi();
const api = get(server.api);
try {
  const [brand, assets, templates, prompts] = await Promise.all([
    api("/api/brand"),
    api("/api/assets"),
    api("/api/templates?all=1"),
    api("/api/prompts"),
  ]);
  const versions = {};
  for (const id of ["core", ...prompts.items.map((p) => p.id)]) versions[id] = await api(`/api/prompts/${id}/versions`).catch(() => []);
  // Системный промпт перевода живёт в файле, а не в API: читаем с диска
  const translate = JSON.parse(fs.readFileSync(path.join(ROOT, "prompts", "translate.json"), "utf8"));
  const snapshot = { builtAt: new Date().toISOString(), brand, assets, templates, prompts, versions, translate };
  fs.writeFileSync(path.join(OUT, "seed", "snapshot.json"), JSON.stringify(snapshot));

  console.log("3/4 Файлы бренда и библиотеки…");
  const files = path.join(OUT, "seed", "files");
  let count = copyDir(path.join(ROOT, "brand"), path.join(files, "brand"));
  for (const a of assets) {
    const dir = path.join(ROOT, "library", "assets", a.id);
    if (fs.existsSync(dir)) count += copyDir(dir, path.join(files, "library", a.id), (n) => n === "meta.json");
  }
  // PNG-версии логотипов (sharp в воркере нет): рендерим здесь, пока API жив
  for (const l of brand.logos.items) {
    if (!l.file) continue;
    fs.mkdirSync(path.join(files, "logo-png"), { recursive: true });
    fs.writeFileSync(path.join(files, "logo-png", `${l.id}.png`), await api(`/api/brand/logo/${l.id}/png`, "bin"));
    count++;
  }
  console.log(`   файлов: ${count}, ассетов: ${assets.length}, шаблонов: ${templates.length}`);
} finally {
  server.stop();
}

console.log("4/4 Итог");
const size = walkSize(OUT);
console.log(`Готово: ${OUT} (${(size.bytes / 1048576).toFixed(1)} МБ, файлов: ${size.count})`);
console.log("Деплой: npx wrangler deploy (секреты: HUB_LOGIN, HUB_PASSWORD, SESSION_SECRET)");

function walkSize(dir, out = { count: 0, bytes: 0 }) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walkSize(f, out);
    else {
      out.count++;
      out.bytes += fs.statSync(f).size;
    }
  }
  return out;
}
