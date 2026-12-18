// Ассеты: meta в docs kind="asset", файлы в D1 library/<id>/…
// Загрузка принимает уже обработанные в браузере картинки (sharp в воркере нет):
// multipart-поля image (webp) + preview (webp) + meta (JSON). Оригинал не храним —
// на бесплатном D1 место дороже, «Скачать исходник» отдаёт image.webp.
import { Hono } from "hono";
import { replacedAsset, ASSET_CATEGORIES, ASSET_STATUSES, type AssetMeta, type AssetStatus } from "@gp/core";
import { logChange } from "./changelog";
import { fileStatements, getDoc, putDoc, listDocs, type Env } from "./store";

type Ctx = { Bindings: Env; Variables: { user: string } };

export const assetsApi = new Hono<Ctx>();

const CATEGORY_IDS: string[] = ASSET_CATEGORIES.map((c) => c.id);
const STATUS_IDS: string[] = ASSET_STATUSES.map((s) => s.id);

const slugify = (s: string) =>
  s.toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

const cleanTags = (tags: unknown): string[] =>
  !Array.isArray(tags) ? [] : [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 30);

const newAssetId = (filename: string) => `${slugify(filename) || "asset"}-${crypto.getRandomValues(new Uint8Array(3)).reduce((s, b) => s + b.toString(16).padStart(2, "0"), "")}`;

async function listAssets(env: Env): Promise<AssetMeta[]> {
  return (await listDocs<AssetMeta>(env, "asset")).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

const getAsset = (env: Env, id: string) => (/^[a-z0-9-]+$/.test(id) ? getDoc<AssetMeta>(env, "asset", id) : Promise.resolve(null));

assetsApi.get("/assets", async (c) => c.json(await listAssets(c.env)));

assetsApi.post("/assets", async (c) => {
  const form = await c.req.parseBody();
  const image = form["image"];
  const preview = form["preview"];
  if (!(image instanceof File) || !(preview instanceof File)) {
    return c.json({ error: "В облачной версии картинки обрабатываются в браузере: нужны поля image и preview" }, 400);
  }
  const [ib, pb] = await Promise.all([image.arrayBuffer(), preview.arrayBuffer()]);
  if (ib.byteLength + pb.byteLength > 12 * 1024 * 1024) {
    return c.json({ error: "Файл слишком большой для облака: после сжатия получилось больше 12 МБ. Уменьшите картинку и попробуйте снова." }, 413);
  }
  let meta: any = {};
  try {
    meta = JSON.parse(String(form["meta"] ?? "{}"));
  } catch {
    return c.json({ error: "Некорректные метаданные" }, 400);
  }
  const origin = String(meta.source?.origin ?? meta.origin ?? image.name ?? "asset");
  const target = String(form["replaceId"] ?? "");
  const previous = target ? await getAsset(c.env, target) : null;
  if (target && !previous) return c.json({ error: "Ассет не найден" }, 404);
  if (!ib.byteLength || !pb.byteLength) return c.json({ error: "Пустая картинка" }, 400);
  const id = previous?.id ?? newAssetId(origin);
  const now = new Date().toISOString();
  const doc: AssetMeta = {
    id,
    name: String(meta.name ?? origin.replace(/\.[^.]+$/, "")).slice(0, 120),
    category: CATEGORY_IDS.includes(meta.category) ? meta.category : "backgrounds",
    status: STATUS_IDS.includes(meta.status) ? meta.status : "approved",
    tags: cleanTags(meta.tags),
    formats: Array.isArray(meta.formats) ? meta.formats.map(String) : [],
    safeZone: null,
    author: String(meta.author ?? "").trim().slice(0, 80),
    createdAt: now,
    updatedAt: now,
    source: { type: "uploaded", origin },
    original: "image.webp",
    width: Number(meta.width) || 0,
    height: Number(meta.height) || 0,
    hasAlpha: !!meta.hasAlpha,
    dominant: typeof meta.dominant === "string" ? meta.dominant : "#808080",
    bytes: ib.byteLength,
  };
  const saved = previous ? replacedAsset(previous, doc) : doc;
  await c.env.DB.batch([
    ...fileStatements(c.env, "library/" + id + "/image.webp", ib, "image/webp"),
    ...fileStatements(c.env, "library/" + id + "/preview.webp", pb, "image/webp"),
    c.env.DB.prepare("INSERT OR REPLACE INTO docs (kind, id, data, updated_at) VALUES (?,?,?,?)")
      .bind("asset", id, JSON.stringify(saved), Date.now()),
  ]);
  await logChange(c.env, "assets", (previous ? "Заменено: " : "Загружено: ") + saved.name, c.get("user"));
  return c.json({ created: [saved], failed: [] }, previous ? 200 : 201);
});

assetsApi.patch("/assets/:id", async (c) => {
  const meta = await getAsset(c.env, c.req.param("id"));
  if (!meta) return c.json({ error: "Ассет не найден" }, 404);
  const patch = await c.req.json<Partial<AssetMeta>>().catch(() => ({}) as Partial<AssetMeta>);
  const next: AssetMeta = { ...meta };
  if (typeof patch.name === "string" && patch.name.trim()) next.name = patch.name.trim().slice(0, 120);
  if (typeof patch.category === "string" && CATEGORY_IDS.includes(patch.category)) next.category = patch.category as AssetMeta["category"];
  if (typeof patch.status === "string" && STATUS_IDS.includes(patch.status)) next.status = patch.status as AssetStatus;
  if (patch.tags !== undefined) next.tags = cleanTags(patch.tags);
  if (Array.isArray(patch.formats)) next.formats = patch.formats.map(String);
  if (typeof patch.author === "string") next.author = patch.author.trim().slice(0, 80);
  if (patch.safeZone === null) next.safeZone = null;
  next.updatedAt = new Date().toISOString();
  await putDoc(c.env, "asset", meta.id, next);
  if (meta.status !== next.status) await logChange(c.env, "assets", `«${next.name}»: статус ${meta.status} → ${next.status}`, c.get("user"));
  return c.json(next);
});

/** «Корзина»: документ переезжает в kind asset-trash, файлы в D1 остаются. */
assetsApi.delete("/assets/:id", async (c) => {
  const meta = await getAsset(c.env, c.req.param("id"));
  if (!meta) return c.json({ error: "Ассет не найден" }, 404);
  await putDoc(c.env, "asset-trash", `${meta.id}-${Date.now()}`, meta);
  await c.env.DB.prepare("DELETE FROM docs WHERE kind = 'asset' AND id = ?").bind(meta.id).run();
  await logChange(c.env, "assets", `«${meta.name}» перенесён в корзину`, c.get("user"));
  return c.json({ ok: true });
});
