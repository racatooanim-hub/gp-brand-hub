import { Hono } from "hono";
import { defaultPostData, type Template, type PostData, type PipelineTask } from "@gp/core";

type Store = {
  template(id: string): Promise<Template | undefined | null>;
  openDraft(id: string, templateId: string, name: string, data: PostData, author: string): Promise<void>;
  list(): Promise<PipelineTask[]>;
  get(id: string): Promise<PipelineTask | null>;
  hasActivePost(id: string): Promise<boolean>;
  image(id: string): Promise<Uint8Array | null>;
  remove(id: string, revision: number): Promise<boolean>;
  save(task: PipelineTask, previous?: number, image?: Uint8Array): Promise<boolean>;
};

export function pipeline<E extends object>(store: (env: E) => Store) {
  const app = new Hono<{ Bindings: E; Variables: { user?: string } }>();
  const author = (c: { get(key: "user"): string | undefined }) => c.get("user") ?? "";
  app.get("/", async c => c.json((await store(c.env).list()).sort((a,b) => b.created - a.created)));
  app.get("/:id", async c => {
    const task = await store(c.env).get(c.req.param("id"));
    return task ? c.json(task) : c.json({error:"Задача не найдена"},404);
  });
  app.post("/:id/draft", async c => {
    const db = store(c.env);
    const task = await db.get(c.req.param("id"));
    if (!task) return c.json({error:"Задача не найдена"},404);
    const id = "task_" + task.id;
    const template = task.templateId && await db.template(task.templateId);
    if (!template || template.archived || template.enabled === false)
      return c.json({error:"Выберите доступный вид поста"},400);
    await db.openDraft(id, template.id, task.text.split("\n")[0].slice(0,80), defaultPostData(template), author(c));
    return c.json({id});
  });
  app.get("/:id/image", async c => {
    const db = store(c.env);
    const task = await db.get(c.req.param("id"));
    const bytes = task?.attachment && await db.image(task.id);
    if (!bytes || !task?.attachment) return c.json({error: "Картинка не найдена"}, 404);
    return new Response(new Uint8Array(bytes).buffer, {headers: {
      "Content-Type": task.attachment.mime, "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    }});
  });
  app.post("/", async c => {
    const multipart = c.req.header("content-type")?.startsWith("multipart/form-data");
    const form = multipart ? await c.req.formData().catch(() => null) : null;
    const body = multipart ? { text: form?.get("text"), templateId: form?.get("templateId"), formats: form?.getAll("format") } : await c.req.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 5000) return c.json({ error: "Введите текст заявки до 5000 символов" }, 400);
    const formats = body.formats ?? [];
    if (!Array.isArray(formats) || formats.length > 50 || formats.some(id => typeof id !== "string" || !id.trim() || id.length > 100))
      return c.json({error: "Некорректный список форматов"}, 400);
    const task: PipelineTask = { formats: [...new Set<string>(formats)], id: crypto.randomUUID(), text, created: Date.now(), stage: "new", example: null, revision: 1 };
    if (author(c)) task.createdBy = author(c);
    if (body.templateId) {
      const t = typeof body.templateId === "string" && await store(c.env).template(body.templateId);
      if (!t || t.archived || t.enabled === false) return c.json({error:"Вид поста недоступен"},400);
      task.templateId = t.id;
    }
    let bytes: Uint8Array | undefined;
    const file = form?.get("image");
    if (file != null) {
      if (typeof file === "string" || !file.size) return c.json({error:"Файл пуст"}, 400);
      if (file.size > 12 * 1024 * 1024) return c.json({error:"Картинка должна быть до 12 МБ"}, 413);
      bytes = new Uint8Array(await file.arrayBuffer());
      const starts = (...values: number[]) => values.every((v,i) => bytes![i] === v);
      const mime = starts(255,216,255) ? "image/jpeg"
        : starts(137,80,78,71,13,10,26,10) ? "image/png"
        : starts(82,73,70,70) && String.fromCharCode(...bytes.slice(8,12)) === "WEBP" ? "image/webp" : null;
      if (!mime) return c.json({error:"Поддерживаются JPG, PNG и WebP"}, 400);
      task.attachment = { name: file.name.slice(0,200), mime };
    }
    if (!await store(c.env).save(task, undefined, bytes)) return c.json({error: "Не удалось создать заявку"}, 409);
    return c.json(task, 201);
  });
  app.delete("/:id", async c => {
    const db = store(c.env);
    const task = await db.get(c.req.param("id"));
    if (!task) return c.json({error:"Заявка не найдена"},404);
    const revision = Number(c.req.query("revision"));
    if (revision !== task.revision || !await db.remove(task.id,revision))
      return c.json({error:"Заявку уже изменили. Проверьте её перед удалением."},409);
    return c.json({ok:true});
  });
  app.put("/:id", async c => {
    const db = store(c.env);
    const task = await db.get(c.req.param("id"));
    if (!task) return c.json({error:"Заявка не найдена"}, 404);
    let body = await c.req.json().catch(() => null);
    if (body?.stage === undefined) body = { ...body, stage: task.stage, example: task.example };
    if (!["new", "ready", "done"].includes(body?.stage)) return c.json({error:"Выберите этап"}, 400);
    const example = body.stage === "done" ? body.example ?? null : null;
    if (example !== null && example !== task.example && (typeof example !== "string" || !await db.hasActivePost(example))) {
      return c.json({error:"Выберите доступный пост вне архива"}, 400);
    }
    const next: PipelineTask = { ...task, stage: body.stage, example, revision: task.revision + 1 };
    if (body.stage === "done" && task.stage !== "done" && author(c)) next.completedBy = author(c);
    else if (body.stage !== "done") delete next.completedBy;
    if (body.templateId && body.templateId !== task.templateId) {
      const t = typeof body.templateId === "string" && await db.template(body.templateId);
      if (!t || t.archived || t.enabled === false) return c.json({error:"Вид поста недоступен"},400);
      next.templateId = t.id;
    }
    if (body.assignee !== undefined) {
      if (body.assignee === null) delete next.assignee;
      else if (typeof body.assignee !== "string" || !body.assignee.trim() || body.assignee.length > 64) return c.json({error:"Некорректный исполнитель"},400);
      else next.assignee = body.assignee.trim();
    }
    if (body.due !== undefined) {
      if (body.due === null) delete next.due;
      else if (typeof body.due !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.due) || new Date(body.due + "T00:00:00Z").toISOString().slice(0,10) !== body.due) return c.json({error:"Некорректный срок"},400);
      else next.due = body.due;
    }
    if (body.revision !== task.revision || !await db.save(next, task.revision))
      return c.json({error:"Заявку уже изменили. Проверьте её и повторите действие."}, 409);
    return c.json(next);
  });
  return app;
}
