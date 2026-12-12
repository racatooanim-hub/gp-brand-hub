/**
 * Вход в веб-версию хаба. Данные и файлы сборки зашифрованы одним ключом (AES-256-GCM).
 * Для каждого пользователя ключ дополнительно зашифрован его паролем (PBKDF2) и лежит в auth.json.
 * Ключ после входа хранится в sessionStorage: он живёт только в этой вкладке и пропадает, когда её закрыть.
 */
const SESSION = "gpbh-session";
const WRONG = "Неверный логин или пароль.";
const enc = new TextEncoder();

interface AuthFile {
  v: 1;
  iter: number;
  users: { id: string; salt: string; iv: string; key: string }[];
}

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

async function loginId(login: string) {
  const hash = await crypto.subtle.digest("SHA-256", enc.encode("gpbh-login:" + login.trim().toLowerCase()));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Проверяет логин и пароль и возвращает ключ данных. */
async function unwrapKey(login: string, password: string): Promise<Uint8Array> {
  if (!crypto?.subtle) throw new Error("Браузер не даёт шифрование: откройте хаб по https.");
  const res = await fetch("./auth.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("Рядом с хабом нет auth.json. Пересоберите архив.");
  const auth = (await res.json()) as AuthFile;
  const id = await loginId(login);
  const u = auth.users.find((x) => x.id === id);
  if (!u) throw new Error(WRONG);
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  const kek = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: fromB64(u.salt), iterations: auth.iter, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(u.iv) }, kek, fromB64(u.key)));
  } catch {
    throw new Error(WRONG);
  }
}

/** Расшифровать файл сборки: "GPE1" + IV(12) + шифротекст с тегом. */
export async function openSealed(buf: ArrayBuffer, key: CryptoKey): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf);
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== "GPE1") throw new Error("Файл данных повреждён или не зашифрован.");
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(4, 16) }, key, b.subarray(16));
}

/** Подключает service worker, который расшифровывает картинки и шрифты, и передаёт ему ключ. */
async function connectWorker(raw: Uint8Array) {
  if (!("serviceWorker" in navigator)) {
    throw new Error("Браузер не поддерживает Service Worker. Откройте хаб в Chrome, Edge, Firefox или Safari, не в режиме инкогнито.");
  }
  await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  const reg = await navigator.serviceWorker.ready;
  const sw = reg.active!;
  // Воркер мог уснуть и забыть ключ: отвечаем на его запрос
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "need-key") e.ports[0]?.postMessage({ raw });
  });
  await new Promise<void>((res) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => res();
    sw.postMessage({ type: "key", raw }, [ch.port2]);
  });
  // Первый заход или жёсткая перезагрузка: страница ещё не под управлением воркера
  if (!navigator.serviceWorker.controller) {
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error("Не удалось подключить расшифровку файлов. Обновите страницу.")), 6000);
      navigator.serviceWorker.addEventListener("controllerchange", () => { clearTimeout(t); res(); }, { once: true });
      sw.postMessage({ type: "claim" });
    });
  }
}

type Starter = (key: CryptoKey) => Promise<void>;
let starter: Starter | null = null;
let started: Promise<void> | null = null;

/** mock.ts регистрирует здесь загрузку данных: она запустится после входа. */
export function onUnlock(fn: Starter) {
  starter = fn;
}

function start(raw: Uint8Array) {
  started ??= (async () => {
    const key = await crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, ["decrypt"]);
    await connectWorker(raw);
    await starter!(key);
  })().catch((e) => {
    started = null;
    throw e;
  });
  return started;
}

export const hasSession = () => !!sessionStorage.getItem(SESSION);

export function resumeSession() {
  const s = sessionStorage.getItem(SESSION);
  if (!s) return Promise.reject(new Error("Нужно войти."));
  return start(fromB64(s)).catch((e) => {
    sessionStorage.removeItem(SESSION);
    throw e;
  });
}

export async function login(name: string, password: string) {
  const raw = await unwrapKey(name, password);
  sessionStorage.setItem(SESSION, toB64(raw));
  await start(raw);
}

export async function logout() {
  sessionStorage.removeItem(SESSION);
  navigator.serviceWorker?.controller?.postMessage({ type: "logout" });
  location.reload();
}
