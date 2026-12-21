import { Hono } from "hono";
import type { PipelineTask } from "@gp/core";

type Store = {
  list(): Promise<PipelineTask[]>;
  get(id: string): Promise<PipelineTask | null>;
  isExample(id: string): Promise<boolean>;
  image(id: string): Promise<Uint8Array | null>;
  save(task: PipelineTask, previous?: number, image?: Uint8Array): Promise<boolean>;
};

export function pipeline<E extends object>(store: (env: E) => Store) {
  const app = new Hono<{ Bindings: E }>();
  app.get("/", async c => c.json((await store(c.env).list()).sort((a,b) => b.created - a.created)));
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
    const body = multipart ? { text: form?.get("text"), formats: form?.getAll("format") } : await c.req.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 5000) return c.json({ error: "Введите текст заявки до 5000 символов" }, 400);
    const formats = body.formats ?? [];
    if (!Array.isArray(formats) || formats.length > 50 || formats.some(id => typeof id !== "string" || !id.trim() || id.length > 100))
      return c.json({error: "Некорректный список форматов"}, 400);
    const task: PipelineTask = { formats: [...new Set<string>(formats)], id: crypto.randomUUID(), text, created: Date.now(), stage: "new", example: null, revision: 1 };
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
