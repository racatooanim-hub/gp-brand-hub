// Тесты воркера: сессия по cookie (подпись/проверка, 401) и хранилище docs на моке D1.
// D1 замокан Map'ой с разбором тех нескольких SQL-запросов, что реально делает store.ts.
import { describe, expect, it, beforeEach } from "vitest";
import app, { type CloudEnv } from "./index";
import { signSession } from "./auth";

type Row = { kind: string; id: string; data: string; updated_at: number };

type FRow = { key: string; idx: number; data: ArrayBuffer };
type MRow = { key: string; size: number; type: string; chunks: number; updated_at: number };

function mockDb() {
  const rows = new Map<string, Row>();
  const chunks = new Map<string, FRow>();
  const metas = new Map<string, MRow>();
  const key = (kind: string, id: string) => `${kind}/${id}`;
  const likeMatch = (key: string, bind: unknown) => key.startsWith(String(bind).replace(/[%\\]/g, ""));
  const delWhereKey = (map: Map<string, { key: string }>, sql: string, binds: unknown[]) => {
    let n = 0;
    for (const k of [...map.keys()]) {
      const hit = sql.includes("LIKE") ? likeMatch(map.get(k)!.key, binds[0]) : map.get(k)!.key === binds[0];
      if (hit) {
        map.delete(k);
        n++;
      }
    }
    return { meta: { changes: n } };
  };
  const run = (sql: string, binds: unknown[]) => {
    sql = sql.trim();
    if (sql.startsWith("CREATE TABLE")) return { meta: { changes: 0 } };
    if (sql.startsWith("INSERT INTO blobs")) {
      const [k, idx, data] = binds;
      chunks.set(`${k}#${idx}`, { key: String(k), idx: Number(idx), data: data as ArrayBuffer });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("INSERT OR REPLACE INTO blob_meta")) {
      const [k, size, type, ch, u] = binds;
      metas.set(String(k), { key: String(k), size: Number(size), type: String(type), chunks: Number(ch), updated_at: Number(u) });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("DELETE FROM blobs")) return delWhereKey(chunks, sql, binds);
    if (sql.startsWith("DELETE FROM blob_meta")) return delWhereKey(metas, sql, binds);
    if (sql.startsWith("INSERT OR REPLACE") || sql.startsWith("INSERT OR IGNORE")) {
      const m = sql.match(/VALUES \('meta','seeded',\?,\?\)/);
      const [kind, id, data, updated_at] = m ? ["meta", "seeded", ...binds] : binds;
      if (sql.startsWith("INSERT OR IGNORE") && rows.has(key(String(kind), String(id)))) return { meta: { changes: 0 } };
      rows.set(key(String(kind), String(id)), { kind: String(kind), id: String(id), data: String(data), updated_at: Number(updated_at) });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("INSERT INTO docs(kind,id,data,updated_at) VALUES('pipeline'")) {
      const [id, data, updated_at] = binds;
      rows.set(key("pipeline", String(id)), { kind: "pipeline", id: String(id), data: String(data), updated_at: Number(updated_at) });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE docs SET data=?, updated_at=? WHERE kind='pipeline'")) {
      const [data, updated_at, id, revision] = binds;
      const row = rows.get(key("pipeline", String(id)));
      if (!row || JSON.parse(row.data).revision !== revision) return { meta: { changes: 0 } };
      row.data = String(data);
      row.updated_at = Number(updated_at);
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
    if (sql.includes("FROM blobs")) {
      const out = [...chunks.values()].filter((r) => r.key === binds[0]).sort((a, b) => a.idx - b.idx);
      return out.map((r) => ({ ...metas.get(r.key), data: r.data }) as unknown as Row);
    }
    if (sql.includes("FROM blob_meta")) {
      const out = [...metas.values()].filter((r) => (sql.includes("LIKE") ? likeMatch(r.key, binds[0]) : r.key === binds[0])).sort((a, b) => a.key.localeCompare(b.key));
      if (sql.startsWith("SELECT key")) return out.map((r) => ({ key: r.key }) as unknown as Row);
      if (sql.startsWith("SELECT 1")) return out.map((r) => ({ x: 1 }) as unknown as Row);
      return out.map((r) => ({ size: r.size, type: r.type }) as unknown as Row);
    }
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
  return {
    DB: mockDb(),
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

  it("Figma читает библиотеку временным ключом без доступа к изменениям", async () => {
    const { figmaKey } = await import("./auth");
    const { key } = await (await call("/api/figma/key", {method:"POST"})).json() as {key:string};
    const request = (path:string, method="GET", token=key) => app.fetch(new Request("http://t"+path, {
      method, headers: { Authorization:"Bearer "+token, Origin:"null" }
    }),e);
    for(const path of ["/api/brand","/api/templates?all=1","/api/drafts","/api/assets","/files/library/foo/image.webp","/files/brand/fonts/Roboto_700Bold.ttf","/api/brand/logo/primary/png"]){
      expect((await request(path,"OPTIONS")).status).toBe(204);
      const res = await request(path);
      expect(res.status).toBe(path.startsWith("/files") || path.endsWith("png") ? 404 : 200);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(res.headers.get("Cache-Control")).toContain("no-store");
    }
    for (const path of ["/api/drafts","/api/figma/key","/api/admin/reseed"]) expect((await request(path,"POST")).status).toBe(401);
    expect((await request("/api/drafts/id","DELETE")).status).toBe(401);
    expect((await request("/api/changelog")).status).toBe(401);
    expect((await request("/api/assets","GET",key+"x")).status).toBe(401);
    expect((await request("/api/assets","GET",await figmaKey(e,"admin",Date.now()-1))).status).toBe(401);
    expect((await call("/api/assets",{headers:{Cookie:"gpbh_session="+key}})).status).toBe(401);
  });

  it("старый шаблон интерфейса получает рамку без перезаписи в D1", async () => {
    const { putDoc, getDoc } = await import("./store");
    const layer = { type: "image", field: "screenshot", box: { x: 0.1, y: 0.4, w: 0.8, h: 0.5 } };
    const t = { id: "ui-settings", title: "Моя версия", fields: [{ id: "screenshot", type: "asset", category: "photos" }],
      layouts: {}, compositions: [{ id: "custom", layouts: { square: { elements: [layer] } } }] };
    await putDoc(e, "template", t.id, t);
    const result = await (await call("/api/templates/ui-settings")).json() as any;
    expect(result.fields[1].id).toBe("frame");
    expect(result.compositions[0].layouts.square.elements[0]).toEqual({ ...layer, frameField: "frame" });
    expect(await getDoc(e, "template", t.id)).toEqual(t);
  });

  it("лайки ассетов, черновиков и экспортов независимы", async () => {
    const mark = (kind: string, liked: boolean) => call("/api/likes/" + kind + "%3Aone", { method: "PUT", body: JSON.stringify({ liked }) });
    for (const kind of ["draft", "export", "asset"]) expect((await mark(kind, true)).status).toBe(200);
    await mark("draft", false);
    expect(((await (await call("/api/likes")).json()) as string[]).sort()).toEqual(["asset:one", "export:one"]);
    expect((await mark("other", true)).status).toBe(400);
  });

  it("черновик сохраняется и читается обратно", async () => {
    const made = (await (await call("/api/drafts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId: "t1", data: { a: 1 }, name: "Ч" }) })).json()) as any;
    expect(made.id).toMatch(/^d_/);
    const got = (await (await call(`/api/drafts/${made.id}`)).json()) as any;
    expect(got.name).toBe("Ч");
    await call(`/api/drafts/${made.id}`, { method: "PUT", body: JSON.stringify({ name: "Ч2" }) });
    expect(((await (await call(`/api/drafts/${made.id}`)).json()) as any).name).toBe("Ч2");
    expect((await call(`/api/drafts/${made.id}`, { method: "DELETE" })).status).toBe(400);
    const arch = (await (await call(`/api/drafts/${made.id}/archive`, { method: "POST" })).json()) as any;
    expect(arch.archivedAt).toBeTruthy();
    expect(arch.archivedBy).toBe("admin");
    // автосохранение не сбрасывает архивность
    await call(`/api/drafts/${made.id}`, { method: "PUT", body: JSON.stringify({ data: { b: 2 } }) });
    expect(((await (await call(`/api/drafts/${made.id}`)).json()) as any).archivedAt).toBe(arch.archivedAt);
    const list = (await (await call("/api/drafts")).json()) as any[];
    expect(list.find((x) => x.id === made.id)?.archivedAt).toBeTruthy();
    const rest = (await (await call(`/api/drafts/${made.id}/restore`, { method: "POST" })).json()) as any;
    expect(rest.archivedAt).toBeNull();
    expect(rest.archivedBy).toBeNull();
    expect((await call(`/api/drafts/${made.id}`, { method: "DELETE" })).status).toBe(400);
    await call(`/api/drafts/${made.id}/archive`, { method: "POST" });
    await call(`/api/drafts/${made.id}`, { method: "DELETE" });
    expect((await call(`/api/drafts/${made.id}`)).status).toBe(404);
    expect((await call("/api/drafts/d_nope/archive", { method: "POST" })).status).toBe(404);
  });

  it("ассет загружается в D1 и отдаётся теми же байтами", async () => {
    const png = new Uint8Array(400 * 1024).fill(7); // >1 чанка FILE_CHUNK? нет — 400К > 256К: два куска
    const fd = new FormData();
    fd.append("image", new File([png], "image.webp", { type: "image/webp" }));
    fd.append("preview", new File([new Uint8Array(100).fill(9)], "preview.webp", { type: "image/webp" }));
    fd.append("meta", JSON.stringify({ name: "Тест", category: "abstract", source: { origin: "test.png" } }));
    const res = await call("/api/assets", { method: "POST", body: fd });
    expect(res.status).toBe(201);
    const created = ((await res.json()) as any).created[0];
    const back = await call(`/files/library/${created.id}/image.webp`);
    expect(back.status).toBe(200);
    const bytes = new Uint8Array(await back.arrayBuffer());
    expect(bytes.length).toBe(png.length);
    expect(bytes[0]).toBe(7);
    expect(bytes[bytes.length - 1]).toBe(7);
    fd.set("replaceId", "missing-id");
    expect((await call("/api/assets", { method: "POST", body: fd })).status).toBe(404);
    fd.set("replaceId", created.id);
    fd.set("meta", JSON.stringify({ name: "Другое", category: "photos", width: 120, height: 45 }));
    fd.set("image", new File([new Uint8Array([5, 6])], "image.webp"));
    fd.set("preview", new File([new Uint8Array([4])], "preview.webp"));
    const replacement = await call("/api/assets", { method: "POST", body: fd });
    expect(replacement.status).toBe(200);
    const saved = ((await replacement.json()) as any).created[0];
    expect(saved).toMatchObject({ id: created.id, name: "Тест", category: "abstract", createdAt: created.createdAt, width: 120, height: 45 });
    expect(await (await call("/api/assets")).json()).toEqual([saved]);
    const preview = await call("/files/library/" + saved.id + "/preview.webp?v=" + saved.updatedAt);
    expect(preview.headers.get("Cache-Control")).toContain("private");
    expect(preview.headers.get("Cache-Control")).toContain("immutable");
    expect([...new Uint8Array(await preview.arrayBuffer())]).toEqual([4]);
    const full = await call("/files/library/" + saved.id + "/image.webp");
    expect([...new Uint8Array(await full.arrayBuffer())]).toEqual([5, 6]);
  });

  it("fileStore: границы чанков — 0 байт, ровно чанк, чанк+1, несколько чанков", async () => {
    const { fileStore, FILE_CHUNK } = await import("./store");
    for (const n of [0, FILE_CHUNK, FILE_CHUNK + 1, FILE_CHUNK * 3 + 7]) {
      const src = new Uint8Array(n).map((_, i) => i % 251);
      await fileStore.put(e, `t/f${n}`, src, "application/octet-stream");
      const got = await fileStore.get(e, `t/f${n}`);
      expect(got?.size).toBe(n);
      expect([...(got?.bytes ?? [])].every((b, i) => b === i % 251)).toBe(true);
      expect(await fileStore.exists(e, `t/f${n}`)).toBe(true);
    }
    expect((await fileStore.list(e, "t/")).length).toBe(4);
    await fileStore.delete(e, "t/f0");
    expect(await fileStore.exists(e, "t/f0")).toBe(false);
    await fileStore.deletePrefix(e, "t/");
    expect((await fileStore.list(e, "t/")).length).toBe(0);
    // перезапись под тем же ключом
    await fileStore.put(e, "t/x", new Uint8Array(5).fill(1), "a/b");
    await fileStore.put(e, "t/x", new Uint8Array(9).fill(2), "a/b");
    expect((await fileStore.get(e, "t/x"))?.size).toBe(9);
  });

  it("слишком большой файл отклоняется понятной ошибкой", async () => {
    const big = new Uint8Array(13 * 1024 * 1024);
    const fd = new FormData();
    fd.append("image", new File([big], "image.webp"));
    fd.append("preview", new File([new Uint8Array(10)], "preview.webp"));
    fd.append("meta", "{}");
    const res = await call("/api/assets", { method: "POST", body: fd });
    expect(res.status).toBe(413);
    expect(((await res.json()) as any).error).toContain("12 МБ");
  });

  it("правка бренда пишется в журнал с именем вошедшего", async () => {
    await call("/api/brand/file/decor", { method: "PUT", body: JSON.stringify({ content: { note: "", items: [] } }) });
    const changes = (await (await call("/api/changelog")).json()) as any[];
    expect(changes[0].who).toBe("admin");
  });
});

describe("аккаунты", () => {
  const PNG = "data:image/png;base64,iVBORw0KGgo=";
  let e: CloudEnv;
  beforeEach(() => {
    e = { ...env(), HUB_LOGIN: undefined, HUB_PASSWORD: undefined, HUB_USERS: JSON.stringify([{ login: "admin", password: "a1" }, { login: "anna", password: "b2" }]) } as CloudEnv;
  });
  const enter = async (user: string, password: string) =>
    (await app.fetch(new Request("http://t/api/login", { method: "POST", body: JSON.stringify({ login: user, password }) }), e)).headers.get("Set-Cookie")!.split(";")[0];
  const as = (cookie: string) => (path: string, init?: RequestInit) =>
    app.fetch(new Request(`http://t${path}`, { ...init, headers: { Cookie: cookie, ...(init?.headers ?? {}) } }), e);
  const put = (path: string, body: unknown) => ({ method: "PUT", body: JSON.stringify(body) });

  it("/api/me и /api/profiles отдают профиль и заглушки для пользователей без профиля", async () => {
    const admin = as(await enter("admin", "a1"));
    expect(await (await admin("/api/me")).json()).toEqual({ login: "admin", name: "admin", avatar: null, title: "", admin: true });
    expect((await app.fetch(new Request("http://t/api/me"), e)).status).toBe(401);
    expect(await (await admin("/api/profiles")).json()).toEqual([
      { login: "admin", name: "admin", avatar: null, updatedAt: null },
      { login: "anna", name: "anna", avatar: null, updatedAt: null },
    ]);
    const saved = await (await admin("/api/me", put("/api/me", { name: " Админ ", avatar: PNG }))).json() as any;
    expect(saved).toMatchObject({ login: "admin", name: "Админ", avatar: PNG });
    expect(await (await admin("/api/me")).json()).toEqual({ login: "admin", name: "Админ", avatar: PNG, title: "", admin: true });
    const list = await (await admin("/api/profiles")).json() as any[];
    expect(list.find((p) => p.login === "admin")).toMatchObject({ name: "Админ", avatar: PNG });
    expect(list.find((p) => p.login === "anna").avatar).toBeNull();
    await admin("/api/me", put("/api/me", { avatar: null }));
    expect(((await (await admin("/api/me")).json()) as any).avatar).toBeNull();
  });

  it("PUT /api/me меняет только свой профиль и проверяет имя и аватарку", async () => {
    const anna = as(await enter("anna", "b2"));
    expect((await anna("/api/me", put("/api/me", { login: "admin", name: "Взлом" }))).status).toBe(403);
    expect(((await (await as(await enter("admin", "a1"))("/api/me")).json()) as any).name).toBe("admin");
    expect((await anna("/api/me", put("/api/me", { name: "x".repeat(41) }))).status).toBe(400);
    expect((await anna("/api/me", put("/api/me", { avatar: "data:image/svg+xml;base64,AAAA" }))).status).toBe(400);
    expect((await anna("/api/me", put("/api/me", { avatar: "http://evil/x.png" }))).status).toBe(400);
    expect((await anna("/api/me", put("/api/me", { avatar: "data:image/webp;base64," + "A".repeat(90000) }))).status).toBe(413);
    expect((await anna("/api/me", put("/api/me", { avatar: "data:image/webp;base64," + "A".repeat(60000) }))).status).toBe(200);
    expect(((await (await anna("/api/me", put("/api/me", { name: "  " }))).json()) as any).name).toBe("anna");
  });

  it("исполнитель и срок задачи сохраняются и снимаются с проверкой версии", async () => {
    const anna = as(await enter("anna", "b2"));
    const made = await (await anna("/api/pipeline", { method: "POST", body: JSON.stringify({ text: "Пост" }) })).json() as any;
    expect(made.createdBy).toBe("anna");
    const admin = as(await enter("admin", "a1"));
    const set = await admin(`/api/pipeline/${made.id}`, put("", { revision: 1, assignee: "admin", due: "2030-12-24" }));
    expect(await set.json()).toMatchObject({ stage: "new", assignee: "admin", due: "2030-12-24", createdBy: "anna", revision: 2 });
    expect((await admin(`/api/pipeline/${made.id}`, put("", { revision: 1, assignee: "anna" }))).status).toBe(409);
    expect((await admin(`/api/pipeline/${made.id}`, put("", { revision: 2, due: "завтра" }))).status).toBe(400);
    const cleared = await (await admin(`/api/pipeline/${made.id}`, put("", { revision: 2, assignee: null, due: null }))).json() as any;
    expect(cleared.assignee).toBeUndefined();
    expect(cleared.due).toBeUndefined();
  });

  it("автор черновика берётся из сессии, а не из тела запроса", async () => {
    const anna = as(await enter("anna", "b2"));
    const made = await (await anna("/api/drafts", { method: "POST", body: JSON.stringify({ templateId: "t1", data: {}, author: "admin" }) })).json() as any;
    expect(made.author).toBe("anna");
    const admin = as(await enter("admin", "a1"));
    await admin(`/api/drafts/${made.id}`, put("", { name: "Правка", author: "admin" }));
    expect(((await (await admin(`/api/drafts/${made.id}`)).json()) as any).author).toBe("anna");
  });

  it("лайки личные, summary показывает остальных, старые общие лайки достаются владельцу", async () => {
    const { putDoc } = await import("./store");
    const admin = as(await enter("admin", "a1"));
    const anna = as(await enter("anna", "b2"));
    await admin("/api/likes");
    await putDoc(e, "like", "asset:old", "asset:old");
    expect(await (await admin("/api/likes")).json()).toEqual(["asset:old"]);
    expect(await (await anna("/api/likes")).json()).toEqual([]);
    const mark = (who: typeof admin, key: string, liked: boolean) => who("/api/likes/" + encodeURIComponent(key), put("", { liked }));
    await mark(anna, "asset:old", true);
    await mark(anna, "draft:d1", true);
    await mark(admin, "draft:d1", true);
    expect((await (await anna("/api/likes")).json() as string[]).sort()).toEqual(["asset:old", "draft:d1"]);
    expect(await (await admin("/api/likes/summary")).json()).toEqual({ "asset:old": ["anna"], "draft:d1": ["anna"] });
    expect(await (await anna("/api/likes/summary")).json()).toEqual({ "asset:old": ["admin"], "draft:d1": ["admin"] });
    await mark(admin, "asset:old", false);
    expect(await (await admin("/api/likes")).json()).toEqual(["draft:d1"]);
    expect(await (await anna("/api/likes")).json()).toEqual(["asset:old", "draft:d1"]);
    await mark(anna, "draft:d1", false);
    expect(await (await admin("/api/likes/summary")).json()).toEqual({ "asset:old": ["anna"] });
  });
});


describe("управление пользователями", () => {
  let e: CloudEnv;
  beforeEach(() => {
    e = { ...env(), HUB_USERS: undefined } as CloudEnv;
  });
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.fetch(new Request(`http://t${path}`, { method: "POST", body: JSON.stringify(body), headers }), e);
  const enter = async (user: string, password: string) => {
    const res = await post("/api/login", { login: user, password });
    return res.status === 200 ? res.headers.get("Set-Cookie")!.split(";")[0] : "";
  };
  const as = (cookie: string) => (method: string, path: string, body?: unknown) =>
    app.fetch(new Request(`http://t${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { Cookie: cookie } }), e);
  const NEW = { login: "anna", name: "Анна", title: "Дизайнер", note: "заметка", password: "Pass1234" };
  const setup = async () => {
    const admin = as(await enter("admin", "s3cret"));
    expect((await admin("POST", "/api/admin/users", NEW)).status).toBe(201);
    return admin;
  };
  const rowsOf = () => [...(e.DB as any).rows.values()] as { kind: string; id: string; data: string }[];

  it("владелец создаёт пользователя, пароль и хэш не возвращаются", async () => {
    const admin = as(await enter("admin", "s3cret"));
    const res = await admin("POST", "/api/admin/users", NEW);
    expect(res.status).toBe(201);
    expect(await res.text()).not.toMatch(/Pass1234|passwordHash|salt|iterations/);
    const raw = await (await admin("GET", "/api/admin/users")).text();
    expect(raw).not.toMatch(/Pass1234|passwordHash|salt|iterations/);
    const arr = JSON.parse(raw) as any[];
    expect(arr.map((u) => [u.login, u.source])).toEqual([["admin", "owner"], ["anna", "user"]]);
    expect(arr[1]).toMatchObject({ name: "Анна", title: "Дизайнер", note: "заметка", disabled: false, createdBy: "admin" });
    const stored = rowsOf().find((r) => r.kind === "user")!;
    expect(JSON.parse(stored.data)).toMatchObject({ iterations: 100000, disabled: false, sv: 1 });
    expect(stored.data).not.toContain("Pass1234");
  });

  it("не владелец получает 403 на все admin/users", async () => {
    await setup();
    const anna = as(await enter("anna", "Pass1234"));
    expect((await anna("POST", "/api/admin/users", { ...NEW, login: "boris" })).status).toBe(403);
    expect((await anna("GET", "/api/admin/users")).status).toBe(403);
    expect((await anna("PUT", "/api/admin/users/anna", { title: "Босс" })).status).toBe(403);
    expect((await anna("DELETE", "/api/admin/users/anna")).status).toBe(403);
    expect((await anna("POST", "/api/admin/reseed", { kinds: ["brand"] })).status).toBe(403);
    expect(await (await anna("GET", "/api/me")).json()).toMatchObject({ login: "anna", name: "Анна", title: "Дизайнер", admin: false });
  });

  it("созданный пользователь входит; неверный пароль не пускает", async () => {
    await setup();
    expect(await enter("anna", "Pass1234")).toMatch(/^gpbh_session=/);
    expect(await enter("anna", "Pass12345")).toBe("");
    expect(await enter("nobody", "Pass1234")).toBe("");
    const cookie = await enter("anna", "Pass1234");
    expect((await as(cookie)("GET", "/api/brand")).status).toBe(200);
    const profiles = (await (await as(cookie)("GET", "/api/profiles")).json()) as any[];
    expect(profiles.find((p) => p.login === "anna")).toMatchObject({ name: "Анна", title: "Дизайнер" });
  }, 30000);

  it("одинаковый ответ на неверный логин и пароль; блок после 5 попыток", async () => {
    await setup();
    const a = await post("/api/login", { login: "anna", password: "x" });
    const b = await post("/api/login", { login: "ghost", password: "x" });
    expect(a.status).toBe(401);
    expect(await a.json()).toEqual(await b.json());
    for (let i = 0; i < 3; i++) await post("/api/login", { login: "anna", password: "x" });
    expect((await post("/api/login", { login: "anna", password: "x" })).status).toBe(401);
    const blocked = await post("/api/login", { login: "anna", password: "Pass1234" });
    expect(blocked.status).toBe(429);
    expect(((await blocked.json()) as any).error).toMatch(/Слишком много попыток, попробуйте через \d+ мин/);
    for (let i = 0; i < 3; i++) await post("/api/login", { login: "ghost", password: "x" });
    expect((await post("/api/login", { login: "ghost", password: "x" })).status).toBe(401);
    expect((await post("/api/login", { login: "ghost", password: "x" })).status).toBe(429);
    const row = rowsOf().find((r) => r.kind === "loginfail" && r.id === "anna")!;
    row.data = JSON.stringify({ ...JSON.parse(row.data), until: Date.now() - 1 });
    expect(await enter("anna", "Pass1234")).toMatch(/^gpbh_session=/);
    expect(rowsOf().some((r) => r.kind === "loginfail" && r.id === "anna")).toBe(false);
  }, 60000);

  it("сброс пароля и отключение разлогинивают, включение не оживляет старую сессию", async () => {
    const admin = await setup();
    const old = await enter("anna", "Pass1234");
    expect((await as(old)("GET", "/api/brand")).status).toBe(200);
    expect((await admin("PUT", "/api/admin/users/anna", { password: "NewPass99" })).status).toBe(200);
    expect((await as(old)("GET", "/api/brand")).status).toBe(401);
    expect(await enter("anna", "Pass1234")).toBe("");
    const fresh = await enter("anna", "NewPass99");
    expect((await as(fresh)("GET", "/api/brand")).status).toBe(200);
    expect((await admin("PUT", "/api/admin/users/anna", { disabled: true })).status).toBe(200);
    expect((await as(fresh)("GET", "/api/brand")).status).toBe(401);
    expect(await enter("anna", "NewPass99")).toBe("");
    await admin("PUT", "/api/admin/users/anna", { disabled: false });
    expect((await as(fresh)("GET", "/api/brand")).status).toBe(401);
    expect(await enter("anna", "NewPass99")).toMatch(/^gpbh_session=/);
  }, 60000);

  it("удаление разлогинивает, авторство и профиль остаются", async () => {
    const admin = await setup();
    const cookie = await enter("anna", "Pass1234");
    const draft = (await (await as(cookie)("POST", "/api/drafts", { templateId: "t1" })).json()) as any;
    expect((await admin("DELETE", "/api/admin/users/anna")).status).toBe(200);
    expect((await as(cookie)("GET", "/api/brand")).status).toBe(401);
    expect((await admin("DELETE", "/api/admin/users/anna")).status).toBe(404);
    expect(((await (await admin("GET", `/api/drafts/${draft.id}`)).json()) as any).author).toBe("anna");
    expect(((await (await admin("GET", "/api/profiles")).json()) as any[]).find((p) => p.login === "anna")?.name).toBe("Анна");
  }, 30000);

  it("владельца нельзя удалить, отключить и изменить; секретных пользователей тоже", async () => {
    const admin = await setup();
    for (const [m, body] of [["DELETE", undefined], ["PUT", { disabled: true }], ["PUT", { password: "Whatever123" }]] as const) {
      expect((await admin(m, "/api/admin/users/admin", body)).status).toBe(400);
    }
    expect(await enter("admin", "s3cret")).toMatch(/^gpbh_session=/);
    e = { ...e, HUB_USERS: JSON.stringify([{ login: "admin", password: "s3cret" }, { login: "Zed", password: "z1" }]) } as CloudEnv;
    expect((await admin("DELETE", "/api/admin/users/Zed")).status).toBe(400);
    expect((await admin("PUT", "/api/admin/users/Zed", { title: "x" })).status).toBe(400);
    expect(((await (await admin("GET", "/api/admin/users")).json()) as any[]).map((u) => u.source)).toEqual(["owner", "secret", "user"]);
  }, 30000);

  it("валидация логина и пароля", async () => {
    const admin = as(await enter("admin", "s3cret"));
    const check = async (patch: object, status: number) => expect((await admin("POST", "/api/admin/users", { ...NEW, ...patch })).status).toBe(status);
    await check({ login: "A" }, 400);
    await check({ login: "Anna" }, 400);
    await check({ login: "a b" }, 400);
    await check({ login: "x".repeat(33) }, 400);
    await check({ password: "short" }, 400);
    await check({ password: "x".repeat(129) }, 400);
    await check({ password: " spaces123 " }, 400);
    await check({ title: "x".repeat(61) }, 400);
    await check({ note: "x".repeat(201) }, 400);
    await check({ login: "admin" }, 409);
    await check({ login: "ADMIN" }, 400);
    await check({ login: "ok.name-1_x" }, 201);
    await check({ login: "ok.name-1_x" }, 409);
    expect((await admin("PUT", "/api/admin/users/ok.name-1_x", { password: "short" })).status).toBe(400);
  }, 30000);

  it("HUB_USERS работает по-старому, логин D1 не совпадает с секретным", async () => {
    e = { ...env(), HUB_LOGIN: undefined, HUB_PASSWORD: undefined, HUB_USERS: JSON.stringify([{ login: "boss", password: "b1" }, { login: "Lena", password: "l1" }]) } as CloudEnv;
    const boss = as(await enter("boss", "b1"));
    expect(await (await boss("GET", "/api/me")).json()).toMatchObject({ login: "boss", admin: true });
    expect((await boss("POST", "/api/admin/users", { ...NEW, login: "lena" })).status).toBe(409);
    expect((await boss("POST", "/api/admin/users", NEW)).status).toBe(201);
    const lena = as(await enter("Lena", "l1"));
    expect(await (await lena("GET", "/api/me")).json()).toMatchObject({ login: "Lena", admin: false });
    expect((await lena("GET", "/api/admin/users")).status).toBe(403);
    const old = await signSession(e, "Lena", Date.now() + 1e6);
    expect((await as(`gpbh_session=${old}`)("GET", "/api/brand")).status).toBe(200);
  }, 30000);

  it("пользователь меняет свой пароль и остаётся в системе; владелец не может", async () => {
    await setup();
    const cookie = await enter("anna", "Pass1234");
    const anna = as(cookie);
    expect((await anna("PUT", "/api/me/password", { current: "wrong", next: "Another123" })).status).toBe(400);
    expect((await anna("PUT", "/api/me/password", { current: "Pass1234", next: "short" })).status).toBe(400);
    const res = await anna("PUT", "/api/me/password", { current: "Pass1234", next: "Another123" });
    expect(res.status).toBe(200);
    const fresh = res.headers.get("Set-Cookie")!.split(";")[0];
    expect((await as(fresh)("GET", "/api/brand")).status).toBe(200);
    expect((await as(cookie)("GET", "/api/brand")).status).toBe(401);
    expect(await enter("anna", "Pass1234")).toBe("");
    expect(await enter("anna", "Another123")).toMatch(/^gpbh_session=/);
    const admin = as(await enter("admin", "s3cret"));
    const r = await admin("PUT", "/api/me/password", { current: "s3cret", next: "Another123" });
    expect(r.status).toBe(400);
    expect(((await r.json()) as any).error).toMatch(/воркера/);
  }, 30000);

  it("имя и должность, заданные админом, видны в /api/me; имя синхронизируется с профилем", async () => {
    const admin = await setup();
    const anna = as(await enter("anna", "Pass1234"));
    await admin("PUT", "/api/admin/users/anna", { name: "Анна К.", title: "Арт-директор", note: "n2" });
    expect(await (await anna("GET", "/api/me")).json()).toMatchObject({ name: "Анна К.", title: "Арт-директор" });
    await anna("PUT", "/api/me", { name: "Аня" });
    const list = (await (await admin("GET", "/api/admin/users")).json()) as any[];
    expect(list.find((u) => u.login === "anna")).toMatchObject({ name: "Аня", title: "Арт-директор", note: "n2" });
  }, 30000);
});
