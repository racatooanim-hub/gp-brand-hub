import { useEffect, useState, useSyncExternalStore } from "react";
import { renderPost, type BrandTokens, type DecorItem, type FormatItem, type Lang, type MotionConfig, type PostData, type RenderEnv, type Template } from "@gp/core";
import { assetUrl, logoPngUrl, type BrandBundle } from "../api";

export const env: RenderEnv = {
  createCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    // Размытие читает пиксели холста: программный холст делает это в разы быстрее ускоренного
    const get = c.getContext.bind(c) as (type: string, opts?: unknown) => unknown;
    (c as { getContext: unknown }).getContext = (type: string, opts?: object) => get(type, { willReadFrequently: true, ...opts });
    return c;
  },
};

/** Ждём, пока загрузятся шрифты бренда, иначе первый рендер пойдёт запасным шрифтом. */
export function useFontsReady(tokens: BrandTokens): boolean {
  const key = JSON.stringify(tokens.fonts);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    setReady(false);
    const families = new Set([tokens.fonts.display.family, tokens.fonts.text.family, tokens.fonts.mono.family]);
    const jobs: Promise<unknown>[] = [];
    for (const f of families) for (const w of [400, 500, 600, 700]) jobs.push(document.fonts.load(`${w} 40px "${f}"`));
    Promise.allSettled(jobs).then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [key]);
  return ready;
}

const imageCache = new Map<string, Promise<HTMLImageElement | undefined>>();

export function loadImage(url: string): Promise<HTMLImageElement | undefined> {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { imageCache.delete(url); resolve(undefined); };
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return p;
}

/** Загружает картинки по ключам и перерисовывает, когда они готовы. */
export function useImageMap(urls: Record<string, string>): Record<string, HTMLImageElement | undefined> {
  const sig = JSON.stringify(urls);
  const [map, setMap] = useState<Record<string, HTMLImageElement | undefined>>({});
  useEffect(() => {
    let alive = true;
    Promise.all(Object.entries(urls).map(async ([k, u]) => [k, await loadImage(u)] as const)).then((es) => {
      if (alive) setMap(Object.fromEntries(es));
    });
    return () => {
      alive = false;
    };
  }, [sig]);
  return map;
}

// ── Общий набор абстракций (brand/decor.json): грузим один раз и отдаём любому холсту ──
let decorKit: DecorItem[] = [];
let decorImages: Record<string, HTMLImageElement | undefined> = {};
let decorVersion = 0;
const decorSubs = new Set<() => void>();
const bump = () => {
  decorVersion++;
  decorSubs.forEach((f) => f());
};

let decorSignature = "";
export function setDecorKit(items: DecorItem[]) {
  const signature = JSON.stringify(items.map(i => [i, assetUrl(i.assetId, "image.webp")]));
  if (signature === decorSignature) return;
  decorSignature = signature;
  decorImages = {};
  decorKit = items;
  bump();
  for (const it of items) {
    if (decorImages[it.assetId]) continue;
    const url = assetUrl(it.assetId, "image.webp");
    void loadImage(url).then((img) => {
      if (signature !== decorSignature) return;
      decorImages = { ...decorImages, [it.assetId]: img };
      bump();
    });
  }
}

/** Меняется, когда набор абстракций или его картинки обновились: по нему холсты перерисовываются */
export function useDecorVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      decorSubs.add(cb);
      return () => void decorSubs.delete(cb);
    },
    () => decorVersion,
  );
}

export function logoUrls(brand: BrandBundle): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of brand.logos.items) if (l.file) out[l.id] = logoPngUrl(l.id);
  return out;
}

export interface DrawArgs {
  brand: BrandTokens;
  template: Template;
  format: FormatItem;
  lang: Lang;
  data: PostData;
  images: Record<string, HTMLImageElement | undefined>;
  logos: Record<string, HTMLImageElement | undefined>;
  assets: Record<string, { id: string; name: string; status: string } | undefined>;
  scale: number;
  placeholders?: boolean;
  /** Момент анимации в секундах (без него пост рисуется статично) */
  time?: number;
  motionConfig?: MotionConfig;
}

export function sceneForPost(a: DrawArgs) {
  return { ...a, decor: decorKit, images: { ...decorImages, ...a.images } };
}

export function drawPost(canvas: HTMLCanvasElement, a: DrawArgs) {
  const W = a.format.width ?? 1080;
  const H = a.format.height ?? 1080;
  const pw = Math.round(W * a.scale);
  const ph = Math.round(H * a.scale);
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  return renderPost(ctx, env, sceneForPost(a));
}

export function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Браузер не смог сохранить картинку"))), type, quality),
  );
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
