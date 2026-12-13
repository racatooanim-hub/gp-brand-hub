// Ассеты: meta в docs kind="asset", файлы в R2 library/<id>/…
// Загрузка принимает уже обработанные в браузере картинки (sharp в воркере нет):
// multipart-поля original + image (webp) + preview (webp) + meta (JSON).
import { Hono } from "hono";
import { ASSET_CATEGORIES, ASSET_STATUSES, type AssetMeta, type AssetStatus } from "@gp/core";
import { logChange } from "./changelog";
import { getDoc, putDoc, listDocs, type Env } from "./store";

type Ctx = { Bindings: Env; Variables: { user: string } };

export const assetsApi = new Hono<Ctx>();

const CATEGORY_IDS: string[] = ASSET_CATEGORIES.map((c) => c.id);
const STATUS_IDS: string[] = ASSET_STATUSES.map((s) => s.id);

const slugify = (s: string) =>
  s.toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

const cleanTags = (tags: unknown): string[] =>
  !Array.isArray(tags) ? [] : [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 30);

const extOf = (name: string) => (name.split(".").pop() ?? "bin").toLowerCase();
const newAssetId = (filename: string) => `${slugify(filename) || "asset"}-${crypto.getRandomValues(new Uint8Array(3)).reduce((s, b) => s + b.toString(16).padStart(2, "0"), "")}`;

async function listAssets(env: Env): Promise<AssetMeta[]> {
  return (await listDocs<AssetMeta>(env, "asset")).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

const getAsset = (env: Env, id: string) => (/^[a-z0-9-]+$/.test(id) ? getDoc<AssetMeta>(env, "asset", id) : Promise.resolve(null));

assetsApi.get("/assets", async (c) => c.json(await listAssets(c.env)));

assetsApi.post("/assets", async (c) => {
  const form = await c.req.parseBody();
  const original = form["original"];
  const image = form["image"];
  const preview = form["preview"];
  if (!(original instanceof File) || !(image instanceof File) || !(preview instanceof File)) {
    return c.json({ error: "В облачной версии картинки обрабатываются в браузере: нужны поля original, image и preview" }, 400);
  }
  let meta: any = {};
  try {
    meta = JSON.parse(String(form["meta"] ?? "{}"));
  } catch {
    return c.json({ error: "Некорректные метаданные" }, 400);
  }
  const id = newAssetId(original.name);
  const ext = extOf(original.name);
  const now = new Date().toISOString();
  const doc: AssetMeta = {
    id,
    name: String(meta.name ?? original.name.replace(/\.[^.]+$/, "")).slice(0, 120),
    category: CATEGORY_IDS.includes(meta.category) ? meta.category : "backgrounds",
    status: STATUS_IDS.includes(meta.status) ? meta.status : "approved",
    tags: cleanTags(meta.tags),
    formats: Array.isArray(meta.formats) ? meta.formats.map(String) : [],
    safeZone: null,
    author: String(meta.author ?? "").trim().slice(0, 80),
    createdAt: now,
    updatedAt: now,
    source: { type: "uploaded", origin: original.name },
    original: `original.${ext}`,
    width: Number(meta.width) || 0,
    height: Number(meta.height) || 0,
    hasAlpha: !!meta.hasAlpha,
    dominant: typeof meta.dominant === "string" ? meta.dominant : "#808080",
    bytes: original.size,
  };
  const [ob, ib, pb] = await Promise.all([original.arrayBuffer(), image.arrayBuffer(), preview.arrayBuffer()]);
  await c.env.FILES.put(`library/${id}/original.${ext}`, ob, { httpMetadata: { contentType: original.type || "application/octet-stream" } });
  await c.env.FILES.put(`library/${id}/image.webp`, ib, { httpMetadata: { contentType: "image/webp" } });
  await c.env.FILES.put(`library/${id}/preview.webp`, pb, { httpMetadata: { contentType: "image/webp" } });
  await putDoc(c.env, "asset", id, doc);
  await logChange(c.env, "assets", `Загружено: ${doc.name}`, c.get("user"));
  return c.json({ created: [doc], failed: [] }, 201);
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

/** «Корзина»: документ переезжает в kind asset-trash, файлы в R2 остаются. */
assetsApi.delete("/assets/:id", async (c) => {
  const meta = await getAsset(c.env, c.req.param("id"));
  if (!meta) return c.json({ error: "Ассет не найден" }, 404);
  await putDoc(c.env, "asset-trash", `${meta.id}-${Date.now()}`, meta);
  await c.env.DB.prepare("DELETE FROM docs WHERE kind = 'asset' AND id = ?").bind(meta.id).run();
  await logChange(c.env, "assets", `«${meta.name}» перенесён в корзину`, c.get("user"));
  return c.json({ ok: true });
});
