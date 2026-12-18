import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  replacedAsset, ASSET_CATEGORIES,
  ASSET_STATUSES,
  formatsForSize,
  rgbToHex,
  type AssetCategory,
  type AssetMeta,
  type AssetSource,
  type AssetStatus,
  type FormatItem,
} from "@gp/core";
import { DIRS, ROOT, readJson, writeFileAtomic } from "./config";

const CATEGORY_IDS: string[] = ASSET_CATEGORIES.map((c) => c.id);
const STATUS_IDS: string[] = ASSET_STATUSES.map((s) => s.id);

export async function readFormats(): Promise<FormatItem[]> {
  const j = await readJson<{ items: FormatItem[] }>(path.join(ROOT, "formats", "formats.json"));
  return j.items;
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function cleanTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 30);
}

/** Преобладающий цвет: цветные пиксели весят больше, чтобы зелёное стекло на чёрном не считалось чёрным. */
async function dominantColor(previewBuf: Buffer): Promise<string> {
  const { data, info } = await sharp(previewBuf)
    .resize(48, 48, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const bins = new Map<number, { w: number; r: number; g: number; b: number }>();
  for (let i = 0; i < info.width * info.height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const a = data[i * 4 + 3] / 255;
    if (a < 0.5) continue;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    const weight = a * (0.1 + sat) * (max < 20 ? 0.2 : 1);
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key) ?? { w: 0, r: 0, g: 0, b: 0 };
    bin.w += weight;
    bin.r += r * weight;
    bin.g += g * weight;
    bin.b += b * weight;
    bins.set(key, bin);
  }
  let best: { w: number; r: number; g: number; b: number } | null = null;
  for (const bin of bins.values()) if (!best || bin.w > best.w) best = bin;
  if (!best || best.w === 0) return "#808080";
  return rgbToHex([best.r / best.w, best.g / best.w, best.b / best.w]);
}

/** Альфа-канал есть у многих PNG, но настоящая прозрачность только если есть непрозрачные не на 100% пиксели. */
export async function hasRealTransparency(buf: Buffer, hasChannel: boolean, isSvg = false): Promise<boolean> {
  if (!hasChannel) return false;
  try {
    const stats = await sharp(buf, isSvg ? { density: 48 } : {}).stats();
    const alpha = stats.channels[3];
    return alpha ? alpha.min < 250 : false;
  } catch {
    return hasChannel;
  }
}

export interface CreateAssetInput {
  buf: Buffer;
  filename: string;
  category?: string;
  status?: AssetStatus;
  name?: string;
  tags?: string[];
  author?: string;
  source?: AssetSource;
  /** Дата создания, если переносим старый файл */
  createdAt?: string;
}

export async function createAsset(input: CreateAssetInput, previous?: AssetMeta): Promise<AssetMeta> {
  const ext = (path.extname(input.filename).slice(1) || "bin").toLowerCase();
  const isSvg = ext === "svg";
  const baseName = input.name?.trim() || path.basename(input.filename, path.extname(input.filename));
  const id = `${slugify(input.filename) || "asset"}-${crypto.randomBytes(3).toString("hex")}`;
  const dir = path.join(DIRS.assets, previous ? ".replace-" + id : id);
  await fs.promises.mkdir(dir, { recursive: true });

  try {
    const probe = await sharp(input.buf).metadata();
    let width = probe.width ?? 0;
    let height = probe.height ?? 0;
    if ((probe.orientation ?? 1) >= 5) [width, height] = [height, width];
    if (!width || !height) throw new Error("Не удалось определить размер изображения");

    const open = () => sharp(input.buf, isSvg ? { density: 144 } : {}).rotate();

    await fs.promises.writeFile(path.join(dir, `original.${ext}`), input.buf);
    await open()
      .resize({ width: 4096, height: 4096, fit: "inside", withoutEnlargement: !isSvg })
      .webp({ quality: 90, alphaQuality: 100 })
      .toFile(path.join(dir, "image.webp"));
    const previewBuf = await open()
      .resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    await fs.promises.writeFile(path.join(dir, "preview.webp"), previewBuf);

    const category = CATEGORY_IDS.includes(input.category ?? "") ? (input.category as AssetCategory) : "backgrounds";
    const now = new Date().toISOString();
    const meta: AssetMeta = {
      id,
      name: baseName,
      category,
      status: input.status && STATUS_IDS.includes(input.status) ? input.status : "approved",
      tags: cleanTags(input.tags),
      formats: formatsForSize(width, height, await readFormats()),
      safeZone: null,
      author: input.author?.trim() ?? "",
      createdAt: input.createdAt ?? now,
      updatedAt: now,
      source: input.source ?? { type: "uploaded", origin: input.filename },
      original: `original.${ext}`,
      width,
      height,
      hasAlpha: await hasRealTransparency(input.buf, probe.hasAlpha ?? false, isSvg),
      dominant: await dominantColor(previewBuf),
      bytes: input.buf.length,
    };
    if (previous) {
      const next = replacedAsset(previous, meta);
      const target = path.join(DIRS.assets, previous.id);
      const backup = path.join(DIRS.trash, previous.id + "-" + id);
      await writeFileAtomic(path.join(dir, "meta.json"), JSON.stringify(next, null, 2));
      await fs.promises.mkdir(DIRS.trash, { recursive: true });
      await fs.promises.rename(target, backup);
      try {
        await fs.promises.rename(dir, target);
      } catch (error) {
        await fs.promises.rename(backup, target);
        throw error;
      }
      return next;
    }
    // meta.json пишем последним: по нему интерфейс узнаёт, что ассет готов
    await writeFileAtomic(path.join(dir, "meta.json"), JSON.stringify(meta, null, 2));
    return meta;
  } catch (err) {
    await fs.promises.rm(dir, { recursive: true, force: true });
    throw err;
  }
}

/** Старые файлы со статусом «inbox» считаем рабочими: системы одобрения больше нет. */
function normalizeMeta(m: AssetMeta): AssetMeta {
  return (m.status as string) === "inbox" ? { ...m, status: "approved" } : m;
}

/** Один раз при старте переписывает meta.json со статусом «inbox». Возвращает число обновлённых. */
export async function migrateInbox(): Promise<number> {
  let n = 0;
  let entries: fs.Dirent[] = [];
  try {
    entries = await fs.promises.readdir(DIRS.assets, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    const file = path.join(DIRS.assets, e.name, "meta.json");
    try {
      const m = await readJson<AssetMeta>(file);
      if ((m.status as string) === "inbox") {
        await writeFileAtomic(file, JSON.stringify({ ...m, status: "approved" }, null, 2));
        n++;
      }
    } catch {
      /* пропускаем */
    }
  }
  return n;
}

export async function listAssets(): Promise<AssetMeta[]> {
  let entries: fs.Dirent[] = [];
  try {
    entries = await fs.promises.readdir(DIRS.assets, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: AssetMeta[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    try {
      out.push(normalizeMeta(await readJson<AssetMeta>(path.join(DIRS.assets, e.name, "meta.json"))));
    } catch {
      /* папка без meta.json: ассет ещё грузится или повреждён */
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getAsset(id: string): Promise<AssetMeta | null> {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  try {
    return normalizeMeta(await readJson<AssetMeta>(path.join(DIRS.assets, id, "meta.json")));
  } catch {
    return null;
  }
}

export async function patchAsset(id: string, patch: Record<string, unknown>): Promise<AssetMeta | null> {
  const meta = await getAsset(id);
  if (!meta) return null;
  const next: AssetMeta = { ...meta };
  if (typeof patch.name === "string" && patch.name.trim()) next.name = patch.name.trim().slice(0, 120);
  if (typeof patch.category === "string" && CATEGORY_IDS.includes(patch.category)) next.category = patch.category as AssetCategory;
  if (typeof patch.status === "string" && STATUS_IDS.includes(patch.status)) next.status = patch.status as AssetStatus;
  if (patch.tags !== undefined) next.tags = cleanTags(patch.tags);
  if (Array.isArray(patch.formats)) next.formats = patch.formats.map(String);
  if (typeof patch.author === "string") next.author = patch.author.trim().slice(0, 80);
  if (patch.safeZone === null) next.safeZone = null;
  next.updatedAt = new Date().toISOString();
  await writeFileAtomic(path.join(DIRS.assets, id, "meta.json"), JSON.stringify(next, null, 2));
  return next;
}

/** Не удаляем навсегда: уносим в library/.trash, откуда можно вернуть руками. */
export async function trashAsset(id: string): Promise<boolean> {
  if (!(await getAsset(id))) return false;
  await fs.promises.mkdir(DIRS.trash, { recursive: true });
  await fs.promises.rename(path.join(DIRS.assets, id), path.join(DIRS.trash, `${id}-${Date.now()}`));
  return true;
}
