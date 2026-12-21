import { expect, it } from "vitest";
import type { PipelineTask } from "@gp/core";
import { pipeline } from "../../pipeline";

it("заявка проходит сборку, сверяет образец и версию и возвращается в работу", async () => {
  const rows = new Map<string,PipelineTask>();
  const app = pipeline(() => ({
    list: async () => [...rows.values()],
    get: async id => rows.get(id) ?? null,
    isExample: async id => id === "sample",
    save: async task => { rows.set(task.id, task); return true; },
  }));
  const send = (body:unknown, id="") => app.request("/"+id, {
    method:id?"PUT":"POST", body:JSON.stringify(body), headers:{"Content-Type":"application/json"}
  });
  expect((await send({text:" "})).status).toBe(400);
  const created = await send({text:" Новый пост "});
  expect(created.status).toBe(201);
  const {id} = await created.json() as PipelineTask;
  expect((await send({revision:1,stage:"ready"},id)).status).toBe(200);
  expect((await send({revision:1,stage:"done"},id)).status).toBe(409);
  expect((await send({revision:2,stage:"done",example:"draft"},id)).status).toBe(400);
  expect((await send({revision:2,stage:"done",example:"sample"},id)).status).toBe(200);
  expect(await (await app.request("/")).json()).toMatchObject([{text:"Новый пост",stage:"done",example:"sample"}]);
  expect(await (await send({revision:3,stage:"ready"},id)).json()).toMatchObject({stage:"ready",example:null});
  expect((await send({revision:4,stage:"done"},id)).status).toBe(200);
});
