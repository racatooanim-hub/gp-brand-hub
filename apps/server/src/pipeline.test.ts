import { readTemplates } from "./templates";
import { expect, it } from "vitest";
import type { PipelineTask } from "@gp/core";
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
    isExample: async id => id === "sample",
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
  expect((await send({revision:2,stage:"done",example:"draft"},id)).status).toBe(400);
  expect((await send({revision:2,stage:"done",example:"sample"},id)).status).toBe(200);
  expect(await (await app.request("/")).json()).toMatchObject([{text:"Новый пост",stage:"done",example:"sample"}]);
  expect(rows.get(id)).toMatchObject({formats:["square","wide"],attachment:{name:"test.png",mime:"image/png"}});
  const image = await app.request("/"+id+"/image");
  expect(image.headers.get("Content-Type")).toBe("image/png");
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(bytes);
  expect(await (await send({revision:3,stage:"ready"},id)).json()).toMatchObject({stage:"ready",example:null});
  expect((await send({revision:4,stage:"done"},id)).status).toBe(200);
  const remove = (revision:number) => app.request("/"+id+"?revision="+revision,{method:"DELETE"});
  expect((await remove(4)).status).toBe(409);
  expect(files.has(id)).toBe(true);
  expect((await remove(5)).status).toBe(200);
  expect((await app.request("/"+id+"/image")).status).toBe(404);
  expect(files.has(id)).toBe(false);
  expect((await remove(5)).status).toBe(404);
  expect(await (await app.request("/")).json()).toEqual([]);
});
