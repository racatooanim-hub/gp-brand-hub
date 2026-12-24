// Управление пользователями: только владелец (ownerLogin). Пользователи хранятся в docs (kind "user", id = логин),
// пароли только хэшем PBKDF2. Секретные пользователи (HUB_LOGIN, HUB_USERS) показываются в списке только для чтения.
import { Hono } from "hono";
import { newCredentials, parseNewUser, parseUserPatch, publicUser, stubProfile, checkPassword, type Profile, type PublicUser, type UserDoc } from "../../accounts";
import { checkUserPassword, blockedMinutes, clearFails, isOwner, ownerLogin, recordFail, sessionCookie, signSession, users, type AuthEnv } from "./auth";
import { logChange } from "./changelog";
import { delDoc, getDoc, listDocs, putDoc, type Env } from "./store";

type Ctx = { Bindings: Env & AuthEnv; Variables: { user: string } };
export const usersApi = new Hono<Ctx>();

const secretUsers = (env: AuthEnv): { login: string; source: "owner" | "secret" }[] => {
  const owner = ownerLogin(env);
  const rest = users(env).filter((u) => u.login !== owner).map((u) => ({ login: u.login, source: "secret" as const }));
  return [...(owner ? [{ login: owner, source: "owner" as const }] : []), ...rest];
};

async function syncProfileName(env: Env, login: string, name: string) {
  const cur = await getDoc<Profile>(env, "profile", login);
  await putDoc(env, "profile", login, { ...stubProfile(login), ...cur, login, name, updatedAt: new Date().toISOString() });
}

usersApi.use("/admin/users*", async (c, next) => {
  if (!isOwner(c.env, c.get("user"))) return c.json({ error: "Управлять пользователями может только владелец" }, 403);
  await next();
});

usersApi.get("/admin/users", async (c) => {
  const out: PublicUser[] = [];
  for (const s of secretUsers(c.env)) {
    const p = await getDoc<Profile>(c.env, "profile", s.login);
    out.push({ login: s.login, name: p?.name || s.login, title: "", note: "", disabled: false, source: s.source, createdAt: null, createdBy: null });
  }
  const docs = (await listDocs<UserDoc>(c.env, "user")).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  for (const d of docs) {
    const p = await getDoc<Profile>(c.env, "profile", d.login);
    out.push({ ...publicUser(d), name: p?.name || d.name || d.login });
  }
  return c.json(out);
});

usersApi.post("/admin/users", async (c) => {
  const input = parseNewUser(await c.req.json().catch(() => null));
  if ("error" in input) return c.json({ error: input.error }, input.status);
  const taken = secretUsers(c.env).some((s) => s.login.toLowerCase() === input.login) || users(c.env).some((u) => u.login.toLowerCase() === input.login);
  if (taken || (await getDoc<UserDoc>(c.env, "user", input.login))) return c.json({ error: "Такой логин уже занят" }, 409);
  const now = new Date().toISOString();
  const doc: UserDoc = {
    login: input.login, name: input.name, title: input.title, note: input.note,
    ...(await newCredentials(input.password)),
    disabled: false, sv: 1, createdAt: now, createdBy: c.get("user"), updatedAt: now,
  };
  await putDoc(c.env, "user", doc.login, doc);
  await syncProfileName(c.env, doc.login, doc.name);
  await logChange(c.env, "users", `Создан пользователь ${doc.login}`, c.get("user"));
  return c.json(publicUser(doc), 201);
});

usersApi.put("/admin/users/:login", async (c) => {
  const login = c.req.param("login");
  const patch = parseUserPatch(await c.req.json().catch(() => null));
  if ("error" in patch) return c.json({ error: patch.error }, patch.status);
  if (isOwner(c.env, login)) return c.json({ error: "Владельца нельзя изменить здесь: его пароль задаётся в настройках воркера, а блокировать его нельзя" }, 400);
  const cur = await getDoc<UserDoc>(c.env, "user", login);
  if (!cur) {
    return secretUsers(c.env).some((s) => s.login === login)
      ? c.json({ error: "Этот пользователь задан секретом воркера и меняется в его настройках" }, 400)
      : c.json({ error: "Пользователь не найден" }, 404);
  }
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
  await putDoc(c.env, "user", login, next);
  if (patch.name !== undefined) await syncProfileName(c.env, login, next.name);
  const what = [patch.password !== undefined && "сброшен пароль", patch.disabled !== undefined && (patch.disabled ? "отключён" : "включён")].filter(Boolean).join(", ");
  await logChange(c.env, "users", `Пользователь ${login}: ${what || "изменены данные"}`, c.get("user"));
  return c.json(publicUser(next));
});

usersApi.delete("/admin/users/:login", async (c) => {
  const login = c.req.param("login");
  if (isOwner(c.env, login) || login === c.get("user")) return c.json({ error: "Владельца и себя удалить нельзя" }, 400);
  if (secretUsers(c.env).some((s) => s.login === login)) return c.json({ error: "Этот пользователь задан секретом воркера и удаляется в его настройках" }, 400);
  if (!(await delDoc(c.env, "user", login))) return c.json({ error: "Пользователь не найден" }, 404);
  await clearFails(c.env, login);
  await logChange(c.env, "users", `Удалён пользователь ${login}`, c.get("user"));
  return c.json({ ok: true });
});

usersApi.put("/me/password", async (c) => {
  const me = c.get("user");
  const body: any = await c.req.json().catch(() => null);
  const doc = await getDoc<UserDoc>(c.env, "user", me);
  if (!doc) return c.json({ error: "Пароль этого аккаунта задаётся в настройках воркера и меняется только там" }, 400);
  const next = checkPassword(body?.next);
  if (typeof next !== "string") return c.json({ error: next.error }, next.status);
  if ((await blockedMinutes(c.env, me)) > 0) return c.json({ error: "Слишком много попыток, попробуйте позже" }, 429);
  if (typeof body?.current !== "string" || !(await checkUserPassword(doc, body.current))) {
    await recordFail(c.env, me);
    return c.json({ error: "Текущий пароль неверный" }, 400);
  }
  await clearFails(c.env, me);
  const updated: UserDoc = { ...doc, ...(await newCredentials(next)), sv: doc.sv + 1, updatedAt: new Date().toISOString() };
  await putDoc(c.env, "user", me, updated);
  const token = await signSession(c.env, me, Date.now() + 30 * 864e5, updated.sv);
  return c.json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token) });
});

