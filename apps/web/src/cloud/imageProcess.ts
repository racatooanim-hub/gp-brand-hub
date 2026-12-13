// Обработка загружаемых ассетов в браузере (sharp в воркере недоступен).
// Повторяет логику apps/server/src/assets.ts: image.webp до 4096px, preview.webp до 640px,
// преобладающий цвет по бинам, альфа-канал по реальным пикселям.
import { formatsForSize, rgbToHex, type AssetCategory, type AssetMeta, type FormatItem } from "@gp/core";

const toWebp = (bmp: ImageBitmap, max: number, quality: number) => {
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0, w, h);
  return { canvas, blob: new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("webp"))), "image/webp", quality)) };
};

/** Преобладающий цвет, как в серверном dominantColor: цветные пиксели весят больше. */
function dominantColor(canvas: HTMLCanvasElement): string {
  const ctx = canvas.getContext("2d")!;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const bins = new Map<number, { w: number; r: number; g: number; b: number }>();
  for (let i = 0; i < width * height; i++) {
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

const hasAlpha = (canvas: HTMLCanvasElement) => {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
};

export interface ProcessedAsset {
  fd: FormData;
  meta: AssetMeta;
}

/** Готовит ассет к загрузке в облако: перекодирует картинки и собирает meta-JSON серверного вида. */
export async function processAssetUpload(file: File, category: AssetCategory, formats: FormatItem[]): Promise<ProcessedAsset> {
  const isSvg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
  let bmp: ImageBitmap;
  try {
    // createImageBitmap не читает SVG: растеризуем его сами
    bmp = isSvg ? await rasterizeSvg(file) : await createImageBitmap(file);
  } catch {
    throw new Error("Не получилось прочитать картинку");
  }
  // Лимит хранилища D1: не больше ~12 МБ на ассет. Сначала жмём сильнее, потом уменьшаем сторону.
  const LIMIT = 12 * 1024 * 1024;
  let imageBlob: Blob | null = null;
  for (const [side, q] of [
    [4096, 0.9],
    [4096, 0.75],
    [4096, 0.6],
    [3072, 0.7],
    [2048, 0.7],
  ] as const) {
    imageBlob = await toWebp(bmp, side, q).blob;
    if (imageBlob.size < LIMIT) break;
  }
  if (!imageBlob || imageBlob.size >= LIMIT) {
    bmp.close();
    throw new Error("Картинка слишком большая для облака: даже после сжатия получается больше 12 МБ. Уменьшите её и попробуйте снова.");
  }
  const preview = toWebp(bmp, 640, 0.8);
  const now = new Date().toISOString();
  const meta: AssetMeta = {
    id: `a_${Math.random().toString(36).slice(2, 8)}`,
    name: file.name.replace(/\.[^.]+$/, "").slice(0, 80),
    category,
    status: "approved",
    tags: [],
    formats: formatsForSize(bmp.width, bmp.height, formats),
    safeZone: null,
    author: "",
    createdAt: now,
    updatedAt: now,
    source: { type: "uploaded", origin: file.name },
    // Оригинал в облаке не храним: «Скачать исходник» отдаст image.webp
    original: "image.webp",
    width: bmp.width,
    height: bmp.height,
    hasAlpha: isSvg || hasAlpha(preview.canvas),
    dominant: dominantColor(preview.canvas),
    bytes: file.size,
  };
  const fd = new FormData();
  fd.append("image", imageBlob, "image.webp");
  fd.append("preview", await preview.blob, "preview.webp");
  fd.append("meta", JSON.stringify(meta));
  bmp.close();
  return { fd, meta };
}

async function rasterizeSvg(file: File): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 512;
    canvas.height = img.naturalHeight || 512;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    return createImageBitmap(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}
