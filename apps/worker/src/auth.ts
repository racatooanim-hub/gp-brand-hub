// Сессия: cookie gpbh_session = "login.expiry.hmac" (секретные пользователи) или
// "login.expiry.sv.hmac" (пользователи из D1, sv — версия сессии), подпись SESSION_SECRET (HMAC-SHA256).
// Логины и пароли — секреты воркера: HUB_LOGIN + HUB_PASSWORD, либо список HUB_USERS (JSON).
import { derivePassword, type UserDoc } from "../../accounts";
import { getDoc, putDoc, delDoc, type Env } from "./store";

const COOKIE = "gpbh_session";
const SESSION_DAYS = 30;

export interface HubUser {
  login: string;
  password: string;
}

export interface AuthEnv {
  HUB_LOGIN?: string;
  HUB_PASSWORD?: string;
  HUB_USERS?: string;
  SESSION_SECRET?: string;
}

/** Список пользователей: HUB_USERS (JSON) имеет приоритет над парой HUB_LOGIN/HUB_PASSWORD. */
export function users(env: AuthEnv): HubUser[] {
  if (env.HUB_USERS) {
    try {
      const list = JSON.parse(env.HUB_USERS) as HubUser[];
      if (Array.isArray(list) && list.length) return list;
    } catch {
      /* падаем на одиночную пару */
    }
  }
  const login = env.HUB_LOGIN?.trim();
  const password = env.HUB_PASSWORD?.trim();
  return login && password ? [{ login, password }] : [];
}

/** Логин, которому достаются старые общие отметки «нравится» (HUB_LOGIN или первый из HUB_USERS). */
export function ownerLogin(env: AuthEnv): string {
  return env.HUB_LOGIN?.trim() || users(env)[0]?.login || "";
}

const enc = new TextEncoder();

async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

/** Сравнение через хэши: время не зависит от длины и места расхождения.
 *  crypto.subtle.timingSafeEqual есть в Workers; в тестах под Node — собственный цикл. */
async function sameSecret(given: string, expected: string): Promise<boolean> {
  if (!expected) return false;
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  const subtle = crypto.subtle as SubtleCrypto & { timingSafeEqual?: (a: ArrayBuffer, b: ArrayBuffer) => boolean };
  if (subtle.timingSafeEqual) return subtle.timingSafeEqual(a, b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= a[i % a.length] ^ b[i % b.length];
  return diff === 0;
}

async function hmac(env: AuthEnv, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(env.SESSION_SECRET ?? ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function signSession(env: AuthEnv, login: string, expires: number, sv?: number): Promise<string> {
  const payload = `${encodeURIComponent(login)}.${expires}${sv === undefined ? "" : "." + sv}`;
  return `${payload}.${await hmac(env, payload)}`;
}

export function sessionCookie(token: string): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`;
}

export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

/** Проверяет cookie и возвращает логин или null. Смена SESSION_SECRET разлогинивает всех;
 *  пользователь из D1 должен существовать, быть включён и иметь ту же версию сессии. */
export async function sessionUser(request: Request, env: AuthEnv & Partial<Env>): Promise<string | null> {
  if (!env.SESSION_SECRET) return null;
  const cookie = request.headers.get("Cookie") ?? "";
  const m = cookie.match(new RegExp(`(?:^|;\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  const parts = m[1].split(".");
  if (parts.length !== 3 && parts.length !== 4) return null;
  const sig = parts[parts.length - 1];
  const signed = parts.slice(0, -1);
  if (Number(signed[1]) < Date.now()) return null;
  const expected = await hmac(env, signed.join("."));
  if (!(await sameSecret(sig, expected))) return null;
  const login = decodeURIComponent(signed[0]);
  if (parts.length === 3) return users(env).some((u) => u.login === login) ? login : null;
  if (!env.DB) return null;
  const doc = await getDoc<UserDoc>(env as Env, "user", login);
  return doc && !doc.disabled && doc.sv === Number(signed[2]) ? login : null;
}

export const isOwner = (env: AuthEnv, login: string) => !!login && login === ownerLogin(env);

/** Проверка пароля пользователя из D1 (хэш PBKDF2, сравнение в постоянное время). */
export async function checkUserPassword(doc: UserDoc | null, password: string): Promise<boolean> {
  const hash = await derivePassword(password, doc?.salt ?? "AAAAAAAAAAAAAAAAAAAAAA==", doc?.iterations ?? 100000);
  return !!doc && (await sameSecret(hash, doc.passwordHash));
}

const FAIL_LIMIT = 5;
const BLOCK_MS = 5 * 60000;
const FAIL_WINDOW_MS = 15 * 60000;
interface FailDoc {
  count: number;
  last: number;
  until: number;
}
const failKey = (login: string) => login.trim().toLowerCase().slice(0, 64);

/** Сколько минут осталось до конца блокировки логина (0 — не заблокирован). */
export async function blockedMinutes(env: Env, login: string): Promise<number> {
  const f = await getDoc<FailDoc>(env, "loginfail", failKey(login));
  return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 60000) : 0;
}

export async function recordFail(env: Env, login: string): Promise<void> {
  const key = failKey(login);
  const now = Date.now();
  const f = await getDoc<FailDoc>(env, "loginfail", key);
  const active = !!f && now - f.last < FAIL_WINDOW_MS && !(f.until && f.until <= now);
  const count = (active ? f!.count : 0) + 1;
  await putDoc(env, "loginfail", key, { count, last: now, until: count >= FAIL_LIMIT ? now + BLOCK_MS : 0 } satisfies FailDoc);
}

export async function clearFails(env: Env, login: string): Promise<void> {
  await delDoc(env, "loginfail", failKey(login));
}

export { sameSecret };

export async function figmaKey(env: AuthEnv, login: string, expires = Date.now() + 30 * 60000) {
  const payload = expires + "." + encodeURIComponent(login).replace(/\./g, "%2E");
  return payload + "." + await hmac(env, "figma/read:" + payload);
}

export async function figmaUser(env: AuthEnv & Partial<Env>, key: string) {
  if (!env.SESSION_SECRET || key.length > 512) return null;
  const [expires, name] = key.split(".");
  if (!Number.isSafeInteger(+expires) || +expires <= Date.now()) return null;
  const user = users(env).find(u => encodeURIComponent(u.login).replace(/\./g, "%2E") === name);
  if (user) return await sameSecret(key, await figmaKey(env, user.login, +expires)) ? user.login : null;
  if (!env.DB || !name) return null;
  const doc = await getDoc<UserDoc>(env as Env, "user", decodeURIComponent(name));
  return doc && !doc.disabled && await sameSecret(key, await figmaKey(env, doc.login, +expires)) ? doc.login : null;
}
