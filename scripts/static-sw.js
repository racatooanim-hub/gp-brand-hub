// Service worker веб-версии хаба: расшифровывает файлы из ./files/ на лету.
// Ключ приходит со страницы после входа и живёт только в памяти. Если браузер усыпил воркер
// и ключ пропал, воркер спрашивает его у открытой вкладки хаба.
// Формат зашифрованного файла: "GPE1" (4 байта) + IV (12 байт) + шифротекст AES-256-GCM с тегом.

const MIME = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml",
  woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf", json: "application/json", txt: "text/plain; charset=utf-8",
};

let key = null;

async function setKey(raw) {
  key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "key") e.waitUntil(setKey(d.raw).then(() => e.ports[0] && e.ports[0].postMessage("ok")));
  else if (d.type === "logout") key = null;
  else if (d.type === "claim") e.waitUntil(self.clients.claim());
});

async function askKey(clientId) {
  const list = [];
  if (clientId) {
    const c = await self.clients.get(clientId);
    if (c) list.push(c);
  }
  list.push(...(await self.clients.matchAll({ type: "window" })));
  for (const c of list) {
    const raw = await new Promise((res) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = (m) => res(m.data && m.data.raw);
      c.postMessage({ type: "need-key" }, [ch.port2]);
      setTimeout(() => res(null), 1500);
    });
    if (raw) {
      await setKey(raw);
      return;
    }
  }
}

const sealed = (b) => b.length > 16 && String.fromCharCode(b[0], b[1], b[2], b[3]) === "GPE1";

async function serve(request, clientId) {
  // no-cache: сверяемся с сервером, иначе после новой версии браузер может отдать старую копию из кэша
  const res = await fetch(request.url, { credentials: "same-origin", cache: "no-cache" });
  if (!res.ok) return res;
  if (!key) await askKey(clientId);
  if (!key) return new Response("Хаб заблокирован: войдите заново", { status: 401 });
  let buf = new Uint8Array(await res.arrayBuffer());
  if (!sealed(buf)) buf = new Uint8Array(await (await fetch(request.url, { credentials: "same-origin", cache: "reload" })).arrayBuffer());
  if (!sealed(buf)) return new Response("Файл не зашифрован", { status: 500 });
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(4, 16) }, key, buf.subarray(16));
  } catch {
    return new Response("Ключ не подходит: войдите заново", { status: 403 });
  }
  const ext = new URL(request.url).pathname.split(".").pop().toLowerCase();
  return new Response(plain, { headers: { "content-type": MIME[ext] || "application/octet-stream", "cache-control": "no-store" } });
}

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  const files = new URL("./files/", self.registration.scope);
  if (url.origin !== files.origin || !url.pathname.startsWith(files.pathname)) return;
  e.respondWith(serve(e.request, e.clientId || e.resultingClientId));
});
