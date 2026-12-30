import { readTemplates } from "./templates";
import { expect, it } from "vitest";
import type { PipelineTask } from "@gp/core";
import { Hono } from "hono";
import { pipeline } from "../../pipeline";

it("заявка проходит сборку, сверяет образец и версию и возвращается в работу", async () => {
  const rows = new Map<string,PipelineTask>();
  const files = new Map<string, Uint8Array>();
  const app = pipeline(() => ({
    template: async id => (await readTemplates()).find(t => t.id === id),
    openDraft: async (id,templateId,name,data) => {
      expect(id).toMatch(/^task_/);
      expect(templateId).toBe("guide-doc");
      expect(name).toBe("Новый пост");
      expect(data.fields).toBeDefined();
    },
    list: async () => [...rows.values()],
    get: async id => rows.get(id) ?? null,
    hasActivePost: async id => id === "sample" || id === "draft",
    image: async id => files.get(id) ?? null,
    remove: async (id, revision) => {
      if (rows.get(id)?.revision !== revision) return false;
      files.delete(id);
      return rows.delete(id);
    },
    save: async (task, _, image) => { if (image) files.set(task.id,image); rows.set(task.id, task); return true; },
  }));
  const send = (body:unknown, id="") => app.request("/"+id, {
    method:id?"PUT":"POST", body:JSON.stringify(body), headers:{"Content-Type":"application/json"}
  });
  expect((await send({text:" "})).status).toBe(400);
  const form = new FormData();
  form.set("templateId","guide-doc");
  form.set("text"," Новый пост ");
  for (const id of ["square","wide","square"]) form.append("format",id);
  form.set("image",new File(["bad"],"test.jpg"));
  expect((await app.request("/", {method:"POST",body:form})).status).toBe(400);
  const bytes = new Uint8Array([137,80,78,71,13,10,26,10]);
  form.set("image",new File([bytes],"test.png"));
  const created = await app.request("/", {method:"POST",body:form});
  expect(created.status).toBe(201);
  const {id} = await created.json() as PipelineTask;
  expect(await (await app.request("/"+id)).json()).toMatchObject({templateId:"guide-doc"});
  expect(await (await app.request("/"+id+"/draft",{method:"POST"})).json()).toEqual({id:"task_"+id});
  expect((await send({revision:1,stage:"ready"},id)).status).toBe(200);
  expect((await send({revision:1,stage:"done"},id)).status).toBe(409);
  expect((await send({revision:2,stage:"done",example:"missing"},id)).status).toBe(400);
  expect((await send({revision:2,stage:"done",example:"sample"},id)).status).toBe(200);
  expect(await (await app.request("/")).json()).toMatchObject([{text:"Новый пост",stage:"done",example:"sample"}]);
  expect(rows.get(id)).toMatchObject({formats:["square","wide"],attachment:{name:"test.png",mime:"image/png"}});
  const image = await app.request("/"+id+"/image");
  expect(image.headers.get("Content-Type")).toBe("image/png");
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(bytes);
  expect(await (await send({revision:3,stage:"ready"},id)).json()).toMatchObject({stage:"ready",example:null});
  expect(await (await send({revision:4,stage:"done",example:"draft"},id)).json()).toMatchObject({stage:"done",example:"draft"});
  const remove = (revision:number) => app.request("/"+id+"?revision="+revision,{method:"DELETE"});
  expect((await remove(4)).status).toBe(409);
  expect(files.has(id)).toBe(true);
  expect((await remove(5)).status).toBe(200);
  expect((await app.request("/"+id+"/image")).status).toBe(404);
  expect(files.has(id)).toBe(false);
  expect((await remove(5)).status).toBe(404);
  expect(await (await app.request("/")).json()).toEqual([]);
});

it("заявка помнит автора и того, кто её завершил, не перезаписывая автора", async () => {
  const rows = new Map<string,PipelineTask>();
  const drafts: string[] = [];
  const inner = pipeline(() => ({
    template: async () => null,
    openDraft: async (_id,_t,_n,_d,author) => { drafts.push(author); },
    list: async () => [...rows.values()],
    get: async id => rows.get(id) ?? null,
    hasActivePost: async () => false,
    image: async () => null,
    remove: async () => true,
    save: async task => { rows.set(task.id, task); return true; },
  }));
  const as = (user: string) => new Hono<{ Variables: { user: string } }>().use("*", async (c, next) => { c.set("user", user); await next(); }).route("/", inner);
  const json = (body: unknown, method: string, id = "") => ({ method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" }, id });
  const created = await (await as("anna").request("/", json({ text: "Пост", createdBy: "admin" }, "POST"))).json() as PipelineTask;
  expect(created.createdBy).toBe("anna");
  const put = (user: string, revision: number, stage: string) => as(user).request("/" + created.id, json({ revision, stage }, "PUT"));
  expect(await (await put("admin", 1, "ready")).json()).toMatchObject({ createdBy: "anna" });
  const done = await (await put("admin", 2, "done")).json() as PipelineTask;
  expect(done).toMatchObject({ createdBy: "anna", completedBy: "admin" });
  const back = await (await put("anna", 3, "ready")).json() as PipelineTask;
  expect(back.createdBy).toBe("anna");
  expect(back.completedBy).toBeUndefined();
  const old = { ...created, id: "old" } as PipelineTask;
  delete old.createdBy;
  rows.set("old", old);
  expect(((await (await as("admin").request("/old/draft", { method: "POST" })).json()) as any).error).toBeDefined();
  expect((await (await as("admin").request("/")).json() as PipelineTask[]).find(t => t.id === "old")?.createdBy).toBeUndefined();
});

it("исполнитель и срок ставятся и снимаются с проверкой версии и формата", async () => {
  const rows = new Map<string,PipelineTask>();
  const app = pipeline(() => ({
    template: async () => null,
    openDraft: async () => {},
    list: async () => [...rows.values()],
    get: async id => rows.get(id) ?? null,
    hasActivePost: async () => false,
    image: async () => null,
    remove: async () => true,
    save: async (task, previous) => {
      if (previous !== undefined && rows.get(task.id)?.revision !== previous) return false;
      rows.set(task.id, task); return true;
    },
  }));
  const json = (body: unknown, method: string) => ({ method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  const created = await (await app.request("/", json({ text: "Пост" }, "POST"))).json() as PipelineTask;
  const put = (body: object) => app.request("/" + created.id, json(body, "PUT"));
  expect(await (await put({ revision: 1, assignee: "anna", due: "2030-12-24" })).json()).toMatchObject({ stage: "new", assignee: "anna", due: "2030-12-24", revision: 2 });
  expect((await put({ revision: 1, assignee: "bob" })).status).toBe(409);
  expect((await put({ revision: 2, due: "24.12.2030" })).status).toBe(400);
  expect((await put({ revision: 2, due: "2030-02-31" })).status).toBe(400);
  expect((await put({ revision: 2, assignee: "" })).status).toBe(400);
  expect((await put({ revision: 2, assignee: "x".repeat(65) })).status).toBe(400);
  expect((await put({ revision: 2, assignee: 5 })).status).toBe(400);
  const stage = await (await put({ revision: 2, stage: "ready" })).json() as PipelineTask;
  expect(stage).toMatchObject({ stage: "ready", assignee: "anna", due: "2030-12-24" });
  const cleared = await (await put({ revision: 3, assignee: null, due: null })).json() as PipelineTask;
  expect(cleared.assignee).toBeUndefined();
  expect(cleared.due).toBeUndefined();
  expect(cleared.stage).toBe("ready");
});
