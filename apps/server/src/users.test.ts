import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { createUsersApi } from "./users";

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE profiles (login TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', avatar TEXT, updated_at TEXT NOT NULL)");
  const app = new Hono<{ Variables: { user: string } }>();
  app.use("*", async (c, next) => {
    c.set("user", c.req.header("x-dev-user") ?? "local");
    await next();
  });
  app.route("/api", createUsersApi(db));
  const call = (method: string, path: string, body?: unknown, user = "local") =>
    app.request(`/api${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "x-dev-user": user, "content-type": "application/json" } });
  return { db, call };
}

const NEW = { login: "anna", name: "Анна", title: "Дизайнер", note: "заметка", password: "Pass1234" };

describe("локальные пользователи", () => {
  it("только local управляет пользователями", async () => {
    const { call } = setup();
    expect((await call("POST", "/admin/users", NEW, "anna")).status).toBe(403);
    expect((await call("GET", "/admin/users", undefined, "anna")).status).toBe(403);
    expect((await call("POST", "/admin/users", NEW)).status).toBe(201);
    expect((await call("GET", "/admin/users", undefined, "anna")).status).toBe(403);
  });

  it("создание, правка, сброс пароля, отключение, удаление; хэш не возвращается", async () => {
    const { call, db } = setup();
    const created = await call("POST", "/admin/users", NEW);
    expect(await created.text()).not.toMatch(/Pass1234|passwordHash|salt/);
    const raw = await (await call("GET", "/admin/users")).text();
    expect(raw).not.toMatch(/Pass1234|passwordHash|salt|iterations/);
    const list = JSON.parse(raw) as any[];
    expect(list.map((u) => [u.login, u.source])).toEqual([["local", "owner"], ["anna", "user"]]);
    const before = db.prepare("SELECT password_hash, sv FROM users WHERE login = 'anna'").get()!;
    expect(String(before.password_hash)).not.toContain("Pass1234");
    expect((await call("PUT", "/admin/users/anna", { title: "Арт", password: "Other1234" })).status).toBe(200);
    const after = db.prepare("SELECT password_hash, sv FROM users WHERE login = 'anna'").get()!;
    expect(after.password_hash).not.toBe(before.password_hash);
    expect(after.sv).toBe(Number(before.sv) + 1);
    expect(((await (await call("PUT", "/admin/users/anna", { disabled: true })).json()) as any).disabled).toBe(true);
    expect((await call("DELETE", "/admin/users/anna")).status).toBe(200);
    expect((await call("DELETE", "/admin/users/anna")).status).toBe(404);
  });

  it("владельца нельзя удалить и изменить, логин и пароль валидируются, пароль в локальном режиме не меняется", async () => {
    const { call } = setup();
    expect((await call("DELETE", "/admin/users/local")).status).toBe(400);
    expect((await call("PUT", "/admin/users/local", { disabled: true })).status).toBe(400);
    expect((await call("POST", "/admin/users", { ...NEW, login: "local" })).status).toBe(409);
    expect((await call("POST", "/admin/users", { ...NEW, login: "Bad Login" })).status).toBe(400);
    expect((await call("POST", "/admin/users", { ...NEW, password: "short" })).status).toBe(400);
    expect((await call("POST", "/admin/users", NEW)).status).toBe(201);
    expect((await call("POST", "/admin/users", NEW)).status).toBe(409);
    expect((await call("PUT", "/me/password", { current: "a", next: "Another123" })).status).toBe(400);
  });
});
