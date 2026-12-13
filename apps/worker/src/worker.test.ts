// Тесты воркера: сессия по cookie (подпись/проверка, 401) и хранилище docs на моке D1.
// D1 замокан Map'ой с разбором тех нескольких SQL-запросов, что реально делает store.ts.
import { describe, expect, it, beforeEach } from "vitest";
import app, { type CloudEnv } from "./index";

type Row = { kind: string; id: string; data: string; updated_at: number };

function mockDb() {
  const rows = new Map<string, Row>();
  const key = (kind: string, id: string) => `${kind}/${id}`;
  const run = (sql: string, binds: unknown[]) => {
    sql = sql.trim();
    if (sql.startsWith("CREATE TABLE")) return { meta: { changes: 0 } };
    if (sql.startsWith("INSERT OR REPLACE") || sql.startsWith("INSERT OR IGNORE")) {
      const m = sql.match(/VALUES \('meta','seeded',\?,\?\)/);
      const [kind, id, data, updated_at] = m ? ["meta", "seeded", ...binds] : binds;
      if (sql.startsWith("INSERT OR IGNORE") && rows.has(key(String(kind), String(id)))) return { meta: { changes: 0 } };
      rows.set(key(String(kind), String(id)), { kind: String(kind), id: String(id), data: String(data), updated_at: Number(updated_at) });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("DELETE FROM docs")) {
      const lit = sql.match(/WHERE kind = '([^']+)'/);
      const byId = sql.includes("id = ?");
      let n = 0;
      for (const k of [...rows.keys()]) {
        const r = rows.get(k)!;
        const kindOk = lit ? r.kind === lit[1] : r.kind === binds[0];
        const idOk = byId ? r.id === binds[binds.length - 1] : true;
        if (kindOk && idOk) {
          rows.delete(k);
          n++;
        }
      }
      return { meta: { changes: n } };
    }
    throw new Error(`неизвестный SQL: ${sql}`);
  };
  const select = (sql: string, binds: unknown[]): Row[] => {
    // WHERE kind = 'литерал' | WHERE kind = ? | WHERE kind = ? AND id = ? — binds могут включать LIMIT
    let out = [...rows.values()];
    const lit = sql.match(/WHERE kind = '([^']+)'/);
    if (lit) out = out.filter((r) => r.kind === lit[1]);
    else if (sql.includes("kind = ?")) {
      out = out.filter((r) => r.kind === binds[0]);
      if (sql.includes("id = ?")) out = out.filter((r) => r.id === binds[1]);
    }
    if (sql.includes("ORDER BY id DESC")) out.sort((a, b) => b.id.localeCompare(a.id));
    else if (sql.includes("ORDER BY id")) out.sort((a, b) => a.id.localeCompare(b.id));
    const lim = sql.match(/LIMIT \??(\d+)?/);
    if (lim) {
      const n = sql.includes("LIMIT ?") ? Number(binds[binds.length - 1]) : Number(lim[1]);
      out = n < 0 ? out : out.slice(0, n);
    }
    const idOnly = sql.startsWith("SELECT id");
    return out.map((r) => (idOnly ? { id: r.id } : { data: r.data }) as unknown as Row);
  };
  return {
    rows,
    prepare(sql: string) {
      return {
        bind(...binds: unknown[]) {
          return {
            run: () => Promise.resolve(run(sql, binds)),
            first: <T>() => Promise.resolve((select(sql, binds)[0] ?? null) as T | null),
            all: <T>() => Promise.resolve({ results: select(sql, binds) as T[] }),
          };
        },
        run: () => Promise.resolve(run(sql, [])),
      };
    },
    batch: async (stmts: { run: () => Promise<unknown> }[]) => Promise.all(stmts.map((s) => s.run())),
  };
}

const SEED = {
  builtAt: "2026-01-01",
  brand: { tokens: { colors: { primary: "#04bc04" } }, logos: { items: [] }, formats: { items: [] } },
  assets: [],
  templates: [{ id: "t1", title: "Тестовый", enabled: true, order: 1 }],
  prompts: { core: { title: "Ядро" }, items: [] },
  versions: {},
};

function env() {
  const files = new Map<string, { body: ArrayBuffer; type?: string }>();
  return {
    DB: mockDb(),
    FILES: {
      put: async (k: string, body: ArrayBuffer, o?: { httpMetadata?: { contentType?: string } }) => files.set(k, { body, type: o?.httpMetadata?.contentType }),
      get: async (k: string) => (files.has(k) ? { body: files.get(k)!.body, httpMetadata: { contentType: files.get(k)!.type }, httpEtag: "x" } : null),
      _map: files,
    },
    ASSETS: {
      fetch: async (input: string | Request) => {
        const url = typeof input === "string" ? input : input.url;
        if (url.endsWith("/seed/snapshot.json")) return new Response(JSON.stringify(SEED));
        return new Response("nf", { status: 404 });
      },
    },
    HUB_LOGIN: "admin",
    HUB_PASSWORD: "s3cret",
    SESSION_SECRET: "test-secret",
  } as unknown as CloudEnv;
}

const login = async (e: CloudEnv, password = "s3cret") => {
  const res = await app.fetch(new Request("http://t/api/login", { method: "POST", body: JSON.stringify({ login: "admin", password }) }), e);
  return res.headers.get("Set-Cookie")?.split(";")[0];
};

describe("авторизация", () => {
  it("без cookie API отвечает 401", async () => {
    const res = await app.fetch(new Request("http://t/api/brand"), env());
    expect(res.status).toBe(401);
  });

  it("неверный пароль отклоняется, верный — выдаёт cookie и пускает", async () => {
    const e = env();
    expect(await app.fetch(new Request("http://t/api/login", { method: "POST", body: JSON.stringify({ login: "admin", password: "wrong" }) }), e)).toHaveProperty("status", 401);
    const cookie = await login(e);
    expect(cookie).toMatch(/^gpbh_session=/);
    const res = await app.fetch(new Request("http://t/api/templates", { headers: { Cookie: cookie! } }), e);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any[];
    expect(body[0].id).toBe("t1"); // сид импортирован при первом запросе
  });

  it("cookie с чужой подписью не проходит", async () => {
    const e = env();
    const res = await app.fetch(new Request("http://t/api/templates", { headers: { Cookie: "gpbh_session=admin.99999999999.forged" } }), e);
    expect(res.status).toBe(401);
  });
});

describe("docs-хранилище", () => {
  let e: ReturnType<typeof env>;
  let cookie: string;
  beforeEach(async () => {
    e = env();
    cookie = (await login(e))!;
  });
  const call = (path: string, init?: RequestInit) => app.fetch(new Request(`http://t${path}`, { ...init, headers: { Cookie: cookie, ...(init?.headers ?? {}) } }), e);

  it("черновик сохраняется и читается обратно", async () => {
    const made = (await (await call("/api/drafts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId: "t1", data: { a: 1 }, name: "Ч" }) })).json()) as any;
    expect(made.id).toMatch(/^d_/);
    const got = (await (await call(`/api/drafts/${made.id}`)).json()) as any;
    expect(got.name).toBe("Ч");
    await call(`/api/drafts/${made.id}`, { method: "PUT", body: JSON.stringify({ name: "Ч2" }) });
    expect(((await (await call(`/api/drafts/${made.id}`)).json()) as any).name).toBe("Ч2");
    await call(`/api/drafts/${made.id}`, { method: "DELETE" });
    expect((await call(`/api/drafts/${made.id}`)).status).toBe(404);
  });

  it("правка бренда пишется в журнал с именем вошедшего", async () => {
    await call("/api/brand/file/decor", { method: "PUT", body: JSON.stringify({ content: { note: "", items: [] } }) });
    const changes = (await (await call("/api/changelog")).json()) as any[];
    expect(changes[0].who).toBe("admin");
  });
});
