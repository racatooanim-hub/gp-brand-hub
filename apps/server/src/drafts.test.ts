import { afterAll, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { studio } from "./studio";
import { drafts } from "./db";

// Тестовые черновики помечены префиксом и удаляются в конце прогона.
const PREFIX = "vitest-archive-";
const made: string[] = [];

const app = new Hono<{ Variables: { user: string } }>();
app.use("/api/*", async (c, next) => {
  const dev = c.req.header("x-dev-user")?.trim() ?? "";
  c.set("user", /^[\w.-]{1,40}$/.test(dev) ? dev : "local");
  await next();
});
app.route("/api", studio);

const call = (method: string, path: string, body?: unknown, user = "local") =>
  app.request(`/api${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "x-dev-user": user, "content-type": "application/json" },
  });

const create = async (name: string) => {
  const res = await call("POST", "/drafts", { templateId: "t1", name: PREFIX + name, data: {} }, "anna");
  const d = (await res.json()) as { id: string };
  made.push(d.id);
  return d;
};

afterAll(() => {
  for (const id of made) {
    drafts.setArchived(id, "vitest");
    drafts.remove(id);
  }
});

describe("архив черновиков (локальный сервер)", () => {
  it("архив/возврат/удаление только из архива, автор из сессии", async () => {
    const d = await create("one");

    // обычный DELETE запрещён до архива
    expect((await call("DELETE", `/drafts/${d.id}`)).status).toBe(400);

    const arch = (await (await call("POST", `/drafts/${d.id}/archive`, undefined, "anna")).json()) as any;
    expect(arch.archivedAt).toBeTruthy();
    expect(arch.archivedBy).toBe("anna");

    // PUT не сбрасывает архивность
    await call("PUT", `/drafts/${d.id}`, { name: PREFIX + "one-renamed" });
    const afterPut = (await (await call("GET", `/drafts/${d.id}`)).json()) as any;
    expect(afterPut.archivedAt).toBeTruthy();
    expect(afterPut.archivedBy).toBe("anna");

    const rest = (await (await call("POST", `/drafts/${d.id}/restore`)).json()) as any;
    expect(rest.archivedAt).toBeNull();
    expect(rest.archivedBy).toBeNull();

    // после возврата снова нельзя удалить
    expect((await call("DELETE", `/drafts/${d.id}`)).status).toBe(400);

    await call("POST", `/drafts/${d.id}/archive`);
    expect((await call("DELETE", `/drafts/${d.id}`)).status).toBe(200);
    expect((await call("GET", `/drafts/${d.id}`)).status).toBe(404);
    made.splice(made.indexOf(d.id), 1);
  });

  it("архивные помечены в списке, несуществующий id — 404", async () => {
    const d = await create("two");
    await call("POST", `/drafts/${d.id}/archive`);
    const list = (await (await call("GET", "/drafts")).json()) as any[];
    const row = list.find((x) => x.id === d.id);
    expect(row?.archivedAt).toBeTruthy();
    expect((await call("POST", "/drafts/d_nope/archive")).status).toBe(404);
    expect((await call("POST", "/drafts/d_nope/restore")).status).toBe(404);
    expect((await call("DELETE", "/drafts/d_nope")).status).toBe(404);
    await call("POST", `/drafts/${d.id}/restore`);
  });
});
