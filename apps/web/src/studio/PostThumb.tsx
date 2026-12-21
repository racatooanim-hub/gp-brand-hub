import { partnerIds } from "@gp/core";
import { useAssets } from "../context";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AssetInfo, FormatItem, PostData, Template } from "@gp/core";
import { themedAssetUrl, backgroundUrl } from "../api";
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
    if (id) urls[id] = themedAssetUrl(id, data.bgColor, true);
  };

  partnerIds(data).forEach(add);
  for (const ex of data.extras ?? []) add(ex.assetId);
  for (const v of Object.values(data.fields ?? {})) if (v && typeof v === "object" && "assetId" in v) add(v.assetId);
  if (data.backgroundAssetId) urls[data.backgroundAssetId] = backgroundUrl(data,true);
  return urls;
}

// Миниатюр на странице может быть много: рисуем по одной, не блокируя интерфейс
let queue = Promise.resolve();
const enqueue = (job: () => void) => {
  queue = queue.then(() => new Promise<void>((done) => setTimeout(() => { try { job(); } finally { done(); } }, 0)));
};

export function useThumbAssets() {
  const { data } = useAssets();
  return useMemo(() => Object.fromEntries((data ?? []).map(a => [a.id, a])), [data]);
}

interface Props {
  assets: Record<string, AssetInfo>;
  template: Template;
  data: PostData;
  logos: Record<string, HTMLImageElement | undefined>;
  ready: boolean;
  size?: number;
  label?: string;
  /** Формат миниатюры вместо квадратного формата шаблона */
  format?: FormatItem | null;
  /** Ширина в px: высота считается по пропорциям формата (вместо size) */
  width?: number;
}

/** Готовый пост в квадрате: средняя иконка для списков черновиков и экспортов. */
export function PostThumb({ assets, template, data, logos, ready, size = 96, label, format: formatProp, width }: Props) {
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
  const format = useMemo(() => formatProp ?? squareFormat(brand.formats.items, template), [formatProp, brand.formats.items, template]);
  const boxW = width ?? size;
  const boxH = width && format ? Math.round((width * format.height!) / format.width!) : size;
  const urls = useMemo(() => (visible && Object.keys(assets).length ? imageUrls(data) : {}), [data, visible, assets]);
  const images = useImageMap(urls);
  const loaded = Object.keys(images).length >= Object.keys(urls).length;
  const logosLoaded = Object.keys(logos).length > 0 || brand.logos.items.every((l) => !l.file);

  useEffect(() => {
    if (!visible || !ready || !loaded || !logosLoaded || !format) return;
    let alive = true;
    enqueue(() => {
      if (!alive || !ref.current) return;
      const scale = width
        ? (width * Math.max(1, Math.min(2, window.devicePixelRatio || 1))) / format.width!
        : (size * Math.max(2, Math.min(3, window.devicePixelRatio || 1))) / Math.max(format.width!, format.height!);
      drawPost(ref.current, { brand: brand.tokens, template, format, lang: "ru", data, images, logos, assets, scale, placeholders: false });
    });
    return () => {
      alive = false;
    };
  }, [assets, visible, ready, loaded, logosLoaded, format, brand.tokens, template, data, images, logos, size, width, decorVer]);

  return (
    <span ref={box} className="post-thumb" style={{ width: boxW, height: boxH }}>
      {format && <canvas ref={ref} role="img" aria-label={label ?? "Миниатюра поста"} />}
    </span>
  );
}
