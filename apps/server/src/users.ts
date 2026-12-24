// Локальное управление пользователями (для разработки): владелец = "local", пароли не проверяются,
// но хранятся тем же хэшем PBKDF2, что и в облаке. Таблица users в SQLite.
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { newCredentials, parseNewUser, parseUserPatch, publicUser, type PublicUser, type UserDoc } from "../../accounts";

export const OWNER = "local";
const OWNER_NAME = "Локальный пользователь";

export function initUsersTable(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    login TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    iterations INTEGER NOT NULL,
    disabled INTEGER NOT NULL DEFAULT 0,
    sv INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  )`);
}

export function userRow(db: DatabaseSync, login: string): UserDoc | null {
  const r = db.prepare("SELECT * FROM users WHERE login = ?").get(login);
  return r ? rowToDoc(r) : null;
}

const rowToDoc = (r: Record<string, unknown>): UserDoc => ({
  login: String(r.login), name: String(r.name), title: String(r.title), note: String(r.note),
  passwordHash: String(r.password_hash), salt: String(r.salt), iterations: Number(r.iterations),
  disabled: !!r.disabled, sv: Number(r.sv), createdAt: String(r.created_at), createdBy: String(r.created_by), updatedAt: String(r.updated_at),
});

function saveDoc(db: DatabaseSync, d: UserDoc) {
  db.prepare(`INSERT OR REPLACE INTO users (login,name,title,note,password_hash,salt,iterations,disabled,sv,created_at,created_by,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(d.login, d.name, d.title, d.note, d.passwordHash, d.salt, d.iterations, d.disabled ? 1 : 0, d.sv, d.createdAt, d.createdBy, d.updatedAt);
}

function syncProfileName(db: DatabaseSync, login: string, name: string) {
  const cur = db.prepare("SELECT avatar FROM profiles WHERE login = ?").get(login);
  db.prepare("INSERT OR REPLACE INTO profiles (login, name, avatar, updated_at) VALUES (?,?,?,?)")
    .run(login, name, (cur?.avatar as string | null) ?? null, new Date().toISOString());
}

export function createUsersApi(db: DatabaseSync, emit: (topic: "profiles") => void = () => {}) {
  initUsersTable(db);
  const api = new Hono<{ Variables: { user: string } }>();

  api.use("/admin/users*", async (c, next) => {
    if (c.get("user") !== OWNER) return c.json({ error: "Управлять пользователями может только владелец" }, 403);
    await next();
  });

  api.get("/admin/users", (c) => {
    const owner = db.prepare("SELECT name FROM profiles WHERE login = ?").get(OWNER);
    const out: PublicUser[] = [{ login: OWNER, name: String(owner?.name || OWNER_NAME), title: "", note: "", disabled: false, source: "owner", createdAt: null, createdBy: null }];
    for (const r of db.prepare("SELECT * FROM users ORDER BY created_at, login").all()) {
      const d = rowToDoc(r);
      const p = db.prepare("SELECT name FROM profiles WHERE login = ?").get(d.login);
      out.push({ ...publicUser(d), name: String(p?.name || d.name || d.login) });
    }
    return c.json(out);
  });

  api.post("/admin/users", async (c) => {
    const input = parseNewUser(await c.req.json().catch(() => null));
    if ("error" in input) return c.json({ error: input.error }, input.status);
    if (input.login === OWNER || userRow(db, input.login)) return c.json({ error: "Такой логин уже занят" }, 409);
    const now = new Date().toISOString();
    const doc: UserDoc = {
      login: input.login, name: input.name, title: input.title, note: input.note,
      ...(await newCredentials(input.password)),
      disabled: false, sv: 1, createdAt: now, createdBy: c.get("user"), updatedAt: now,
    };
    saveDoc(db, doc);
    syncProfileName(db, doc.login, doc.name);
    emit("profiles");
    return c.json(publicUser(doc), 201);
  });

  api.put("/admin/users/:login", async (c) => {
    const login = c.req.param("login");
    const patch = parseUserPatch(await c.req.json().catch(() => null));
    if ("error" in patch) return c.json({ error: patch.error }, patch.status);
    if (login === OWNER) return c.json({ error: "Владельца нельзя изменить здесь" }, 400);
    const cur = userRow(db, login);
    if (!cur) return c.json({ error: "Пользователь не найден" }, 404);
    const next: UserDoc = { ...cur, updatedAt: new Date().toISOString() };
    if (patch.name !== undefined) next.name = patch.name || login;
    if (patch.title !== undefined) next.title = patch.title;
    if (patch.note !== undefined) next.note = patch.note;
    if (patch.disabled !== undefined) {
      if (patch.disabled && !cur.disabled) next.sv = cur.sv + 1;
      next.disabled = patch.disabled;
    }
    if (patch.password !== undefined) {
      Object.assign(next, await newCredentials(patch.password));
      next.sv = Math.max(next.sv, cur.sv) + 1;
    }
    saveDoc(db, next);
    if (patch.name !== undefined) syncProfileName(db, login, next.name);
    emit("profiles");
    return c.json(publicUser(next));
  });

  api.delete("/admin/users/:login", (c) => {
    const login = c.req.param("login");
    if (login === OWNER || login === c.get("user")) return c.json({ error: "Владельца и себя удалить нельзя" }, 400);
    if (!db.prepare("DELETE FROM users WHERE login = ?").run(login).changes) return c.json({ error: "Пользователь не найден" }, 404);
    emit("profiles");
    return c.json({ ok: true });
  });

  api.put("/me/password", (c) => c.json({ error: "В локальном режиме пароли не используются" }, 400));
  return api;
}
