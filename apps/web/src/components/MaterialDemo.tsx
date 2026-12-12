import { useEffect, useRef } from "react";
import { drawDefaultBackground, drawGlass, smoothRectCommands, type GlassKind } from "@gp/core";
import { useBrand } from "../context";
import { env, useFontsReady } from "../studio/browser";

/**
 * Живое превью материала: те же функции, что рисуют посты (фон-пятна, стекло, сглаженные углы).
 * Поэтому цифры в рецепте и картинка здесь всегда совпадают с готовым постом.
 */
export function MaterialDemo({ kind, label }: { kind: GlassKind; label: string }) {
  const { tokens } = useBrand();
  const ready = useFontsReady(tokens);
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify([tokens.glass, tokens.radius, tokens.effects, tokens.colors, tokens.ui, kind]);

  useEffect(() => {
    const c = ref.current;
    if (!c || !ready) return;
    const W = 640;
    const H = 360;
    const px = Math.min(2, window.devicePixelRatio || 1);
    c.width = W * px;
    c.height = H * px;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(px, 0, 0, px, 0, 0);
    const S = 0.6;
    drawDefaultBackground(ctx, tokens, W, H, S, undefined, "blobs");
    // Яркие формы под стеклом, чтобы эффект был виден
    ctx.fillStyle = tokens.ui?.blobs?.[1] ?? "#3ddc3d";
    ctx.beginPath();
    ctx.arc(150, 110, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillRect(420, 70, 12, 220);
    const r = { x: 60, y: 150, w: 520, h: 170 };
    drawGlass(ctx, env, tokens, W * px, H * px, r, tokens.radius.l * S, S, px, kind);
    ctx.fillStyle = tokens.colors.text;
    ctx.font = `900 26px "${tokens.fonts.display.family}"`;
    ctx.fillText(label, r.x + 28, r.y + 62);
    ctx.fillStyle = tokens.colors.textMuted;
    ctx.font = `400 14px "${tokens.fonts.text.family}"`;
    ctx.fillText(kind === "fluted" ? "ribWidth, distortion, highlight" : "blur, fill, stroke, noise", r.x + 28, r.y + 92);
  }, [key, ready]);

  return <canvas ref={ref} className="material-canvas" aria-label={label} />;
}

/** Образец сглаженного угла рядом с обычным скруглением, SVG из той же геометрии, что и в постах. */
export function CornerDemo() {
  const { tokens: t } = useBrand();
  const R = t.radius.xl;
  const box = { x: 4, y: 4, w: 160, h: 120 };
  const d = (sm: number) => {
    const f = (n: number) => +n.toFixed(2);
    return smoothRectCommands(box, R, sm)
      .map((c) => (c[0] === "M" || c[0] === "L" ? `${c[0]}${f(c[1])} ${f(c[2])}` : c[0] === "C" ? `C${f(c[1])} ${f(c[2])} ${f(c[3])} ${f(c[4])} ${f(c[5])} ${f(c[6])}` : `A${f(c[3])} ${f(c[3])} 0 0 1 ${f(c[1])} ${f(c[2])}`))
      .join("") + "Z";
  };
  return (
    <div className="corner-demo">
      <figure><svg viewBox="0 0 168 128"><path d={d(0)} /></svg><figcaption>Обычное скругление</figcaption></figure>
      <figure><svg viewBox="0 0 168 128"><path d={d(t.radius.smoothing)} className="on" /></svg><figcaption>Сглаживание {t.radius.smoothing}</figcaption></figure>
    </div>
  );
}
