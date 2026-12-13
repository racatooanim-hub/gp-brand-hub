import { useEffect, useMemo, useRef, useState } from "react";
import type { FormatItem, PostData, Template } from "@gp/core";
import { FILES, localAssetUrl } from "../api";
import { useBrand } from "../context";
import { drawPost, useDecorVersion, useImageMap } from "./browser";

/** Квадратный формат шаблона, а если его нет, самый близкий к квадрату. */
function squareFormat(formats: FormatItem[], t: Template): FormatItem | null {
  const own = formats.filter((f) => t.formats.includes(f.id) && f.width && f.height);
  if (!own.length) return null;
  return own.reduce((best, f) => (Math.abs(f.width! / f.height! - 1) < Math.abs(best.width! / best.height! - 1) ? f : best));
}

function imageUrls(data: PostData): Record<string, string> {
  const urls: Record<string, string> = {};
  const add = (id?: string | null) => {
    if (id) urls[id] = localAssetUrl(id, "image.webp") ?? `${FILES}/library/${id}/image.webp`;
  };
  add(data.backgroundAssetId);
  add(data.partnerLogo);
  for (const ex of data.extras ?? []) add(ex.assetId);
  for (const v of Object.values(data.fields ?? {})) if (v && typeof v === "object" && "assetId" in v) add(v.assetId);
  return urls;
}

// Миниатюр на странице может быть много: рисуем по одной, не блокируя интерфейс
let queue = Promise.resolve();
const enqueue = (job: () => void) => {
  queue = queue.then(() => new Promise<void>((done) => setTimeout(() => { try { job(); } finally { done(); } }, 0)));
};

interface Props {
  template: Template;
  data: PostData;
  logos: Record<string, HTMLImageElement | undefined>;
  ready: boolean;
  size?: number;
  label?: string;
}

/** Готовый пост в квадрате: средняя иконка для списков черновиков и экспортов. */
export function PostThumb({ template, data, logos, ready, size = 96, label }: Props) {
  const brand = useBrand();
  const decorVer = useDecorVersion();
  const ref = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  // Рисуем, только когда миниатюра доезжает до экрана: черновиков бывают десятки
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el || visible) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  const format = useMemo(() => squareFormat(brand.formats.items, template), [brand.formats.items, template]);
  const urls = useMemo(() => (visible ? imageUrls(data) : {}), [data, visible]);
  const images = useImageMap(urls);
  const loaded = Object.keys(images).length >= Object.keys(urls).length;
  const logosLoaded = Object.keys(logos).length > 0 || brand.logos.items.every((l) => !l.file);

  useEffect(() => {
    if (!visible || !ready || !loaded || !logosLoaded || !format) return;
    let alive = true;
    enqueue(() => {
      if (!alive || !ref.current) return;
      const scale = (size * Math.max(2, Math.min(3, window.devicePixelRatio || 1))) / Math.max(format.width!, format.height!);
      drawPost(ref.current, { brand: brand.tokens, template, format, lang: "ru", data, images, logos, assets: {}, scale, placeholders: false });
    });
    return () => {
      alive = false;
    };
  }, [visible, ready, loaded, logosLoaded, format, brand.tokens, template, data, images, logos, size, decorVer]);

  return (
    <span ref={box} className="post-thumb" style={{ width: size, height: size }}>
      {format && <canvas ref={ref} role="img" aria-label={label ?? "Миниатюра поста"} />}
    </span>
  );
}
