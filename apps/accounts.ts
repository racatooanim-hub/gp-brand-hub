export interface Profile {
  login: string;
  name: string;
  avatar: string | null;
  updatedAt: string | null;
  title?: string;
}

export const NAME_MAX = 40;
export const AVATAR_MAX = 82000;
const AVATAR_RE = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export const stubProfile = (login: string, name = login): Profile => ({ login, name, avatar: null, updatedAt: null });

export function parseProfilePatch(body: unknown): { error: string; status: 400 | 413 } | { name?: string; avatar?: string | null } {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: { name?: string; avatar?: string | null } = {};
  if (b.name !== undefined) {
    if (typeof b.name !== "string") return { error: "Некорректное имя", status: 400 };
    const name = b.name.trim();
    if (name.length > NAME_MAX) return { error: `Имя не длиннее ${NAME_MAX} символов`, status: 400 };
    out.name = name;
  }
  if (b.avatar !== undefined) {
    if (b.avatar === null) out.avatar = null;
    else if (typeof b.avatar !== "string" || !AVATAR_RE.test(b.avatar)) return { error: "Аватарка должна быть картинкой webp, png или jpeg", status: 400 };
    else if (b.avatar.length > AVATAR_MAX) return { error: "Аватарка слишком большая, нужна до 60 КБ", status: 413 };
    else out.avatar = b.avatar;
  }
  return out;
}


export const TITLE_MAX = 60;
export const NOTE_MAX = 200;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const PBKDF2_ITERATIONS = 100000;
const LOGIN_RE = /^[a-z0-9._-]{2,32}$/;

export interface UserDoc {
  login: string;
  name: string;
  title: string;
  note: string;
  passwordHash: string;
  salt: string;
  iterations: number;
  disabled: boolean;
  sv: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}

export type UserSource = "owner" | "secret" | "user";

/** Пользователь в ответе API: без хэша, соли и версии сессии. */
export interface PublicUser {
  login: string;
  name: string;
  title: string;
  note: string;
  disabled: boolean;
  source: UserSource;
  createdAt: string | null;
  createdBy: string | null;
}

export const publicUser = (u: UserDoc): PublicUser => ({
  login: u.login,
  name: u.name || u.login,
  title: u.title ?? "",
  note: u.note ?? "",
  disabled: !!u.disabled,
  source: "user",
  createdAt: u.createdAt ?? null,
  createdBy: u.createdBy ?? null,
});

type Bad = { error: string; status: 400 };
const bad = (error: string): Bad => ({ error, status: 400 });

export function checkPassword(v: unknown): string | Bad {
  if (typeof v !== "string") return bad("Укажите пароль");
  if (v.length < PASSWORD_MIN) return bad(`Пароль не короче ${PASSWORD_MIN} символов`);
  if (v.length > PASSWORD_MAX) return bad(`Пароль не длиннее ${PASSWORD_MAX} символов`);
  if (v !== v.trim()) return bad("Пароль не должен начинаться или заканчиваться пробелом");
  return v;
}

function textField(v: unknown, label: string, max: number): string | Bad {
  if (typeof v !== "string") return bad(`Некорректное поле «${label}»`);
  const s = v.trim();
  return s.length > max ? bad(`Поле «${label}» не длиннее ${max} символов`) : s;
}

export interface NewUserInput {
  login: string;
  name: string;
  title: string;
  note: string;
  password: string;
}

export function parseNewUser(body: unknown): Bad | NewUserInput {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.login !== "string" || !LOGIN_RE.test(b.login.trim())) {
    return bad("Логин: 2-32 символа, a-z, 0-9, точка, дефис, подчёркивание, без заглавных");
  }
  const fields = [textField(b.name ?? "", "Имя", NAME_MAX), textField(b.title ?? "", "Должность", TITLE_MAX), textField(b.note ?? "", "Заметка", NOTE_MAX)];
  for (const f of fields) if (typeof f !== "string") return f;
  const password = checkPassword(b.password);
  if (typeof password !== "string") return password;
  const login = b.login.trim();
  return { login, name: (fields[0] as string) || login, title: fields[1] as string, note: fields[2] as string, password };
}

export interface UserPatch {
  name?: string;
  title?: string;
  note?: string;
  disabled?: boolean;
  password?: string;
}

export function parseUserPatch(body: unknown): Bad | UserPatch {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: UserPatch = {};
  for (const [key, label, max] of [["name", "Имя", NAME_MAX], ["title", "Должность", TITLE_MAX], ["note", "Заметка", NOTE_MAX]] as const) {
    if (b[key] === undefined) continue;
    const v = textField(b[key], label, max);
    if (typeof v !== "string") return v;
    out[key] = v;
  }
  if (b.disabled !== undefined) {
    if (typeof b.disabled !== "boolean") return bad("Некорректный статус");
    out.disabled = b.disabled;
  }
  if (b.password !== undefined) {
    const p = checkPassword(b.password);
    if (typeof p !== "string") return p;
    out.password = p;
  }
  return out;
}

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** PBKDF2-SHA256, 256 бит, результат в base64. */
export async function derivePassword(password: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromB64(salt), iterations }, key, 256);
  return toB64(new Uint8Array(bits));
}

export async function newCredentials(password: string): Promise<Pick<UserDoc, "passwordHash" | "salt" | "iterations">> {
  const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
  return { passwordHash: await derivePassword(password, salt, PBKDF2_ITERATIONS), salt, iterations: PBKDF2_ITERATIONS };
}
