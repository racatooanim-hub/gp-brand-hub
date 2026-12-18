import { useEffect, useState } from "react";
import { MODEL_SIZE, modelSquare, type AssetMeta } from "@gp/core";
import { assetUrl } from "../api";
import { env, loadImage } from "../studio/browser";

export const assetSize = (a: AssetMeta) => a.category === "3d" ? `${MODEL_SIZE}×${MODEL_SIZE}` : `${a.width}×${a.height}`;

export function AssetImage({ id, category, alt = "", large = false }: { id: string; category?: string; alt?: string; large?: boolean }) {
  const src = assetUrl(id, large ? "image.webp" : "preview.webp");
  const [failed, setFailed] = useState("");
  const [loaded, setLoaded] = useState("");
  const [square, setSquare] = useState<{ src: string; url: string }>();
  useEffect(() => {
    if (category !== "3d" || loaded !== src) return;
    let active = true;
    let url: string | undefined;
    loadImage(src).then(img => {
      if (!active || !img) return;
      const canvas: HTMLCanvasElement = modelSquare(env, img, large ? 1024 : 512);
      canvas.toBlob(blob => {
        if (!active || !blob) return;
        url = URL.createObjectURL(blob);
        setSquare({ src, url });
      }, "image/webp", 0.96);
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, category, large, loaded]);
  return <img key={src} className={loaded === src || failed === src ? "" : "asset-loading"} decoding="async" onLoad={() => setLoaded(src)} onError={() => setFailed(src)} src={category === "3d" && square?.src === src ? square.url : src} alt={alt} loading={large ? "eager" : "lazy"} />;
}

export async function downloadModel(asset: AssetMeta) {
  const img = await loadImage(assetUrl(asset.id, "image.webp"));
  if (!img) throw new Error("Не удалось загрузить модель");
  const canvas: HTMLCanvasElement = modelSquare(env, img);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.98));
  if (!blob) throw new Error("Не удалось сохранить модель");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = asset.name + "-" + MODEL_SIZE + ".webp";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
