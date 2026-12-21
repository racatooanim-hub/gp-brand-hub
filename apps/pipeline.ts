import { Hono } from "hono";
import type { PipelineTask } from "@gp/core";

type Store = {
  list(): Promise<PipelineTask[]>;
  get(id: string): Promise<PipelineTask | null>;
  isExample(id: string): Promise<boolean>;
  save(task: PipelineTask, previous?: number): Promise<boolean>;
};

export function pipeline<E extends object>(store: (env: E) => Store) {
  const app = new Hono<{ Bindings: E }>();
  app.get("/", async c => c.json((await store(c.env).list()).sort((a,b) => b.created - a.created)));
  app.post("/", async c => {
    const body = await c.req.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 5000) return c.json({ error: "Введите текст заявки до 5000 символов" }, 400);
    const task: PipelineTask = { id: crypto.randomUUID(), text, created: Date.now(), stage: "new", example: null, revision: 1 };
    if (!await store(c.env).save(task)) return c.json({error: "Не удалось создать заявку"}, 409);
    return c.json(task, 201);
  });
  app.put("/:id", async c => {
    const db = store(c.env);
    const task = await db.get(c.req.param("id"));
    if (!task) return c.json({error:"Заявка не найдена"}, 404);
    const body = await c.req.json().catch(() => null);
    if (!["new", "ready", "done"].includes(body?.stage)) return c.json({error:"Выберите этап"}, 400);
    const example = body.stage === "done" ? body.example ?? null : null;
    if (example !== null && (typeof example !== "string" || !await db.isExample(example))) {
      return c.json({error:"Выберите пост из образцов"}, 400);
    }
    const next = { ...task, stage: body.stage, example, revision: task.revision + 1 };
    if (body.revision !== task.revision || !await db.save(next, task.revision))
      return c.json({error:"Заявку уже изменили. Проверьте её и повторите действие."}, 409);
    return c.json(next);
  });
  return app;
}
