import type { BrandTokens } from "../tokens";
import type { Align, RenderEnv } from "./types";
import { cardPath, opaqueBounds, type Rect } from "./paint";
import { BG_THEMES, type BgTheme } from "./theme";

const lightMarks = new WeakMap<object, boolean>();
function isLight(env: RenderEnv, image: any, src: Rect) {
  if (!lightMarks.has(image)) {
    const ctx = env.createCanvas(32, 32).getContext("2d");
    ctx.drawImage(image, src.x, src.y, src.w, src.h, 0, 0, 32, 32);
    const pixels = ctx.getImageData(0, 0, 32, 32).data;
    let light = 0, alpha = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      light += (pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722) * pixels[i + 3];
      alpha += pixels[i + 3];
    }
    lightMarks.set(image, light > alpha * 135);
  }
  return lightMarks.get(image);
}

export function logoBadges(env: RenderEnv, brand: BrandTokens, theme: BgTheme, scale: number,
  own: any, partners: any[], area: Rect, align: Align, maxWidth: number, row = false) {
  const spacing = brand.grid?.spacing;
  const pad = (spacing?.[3] ?? 16) * scale;
  const side = (spacing?.[4] ?? 24) * scale;
  const icon = (spacing?.[6] ?? 48) * scale;
  const height = icon + 2 * pad;
  const pieces = [own, ...partners].flatMap((img, i) => {
    if (!img) return [];
    const src = opaqueBounds(env, img) ?? { x: 0, y: 0, w: img.width, h: img.height };
    if (!src.w || !src.h) return [];
    const k = Math.min(icon / src.h, icon * (i ? 4 : 2) / src.w);
    return [{ img, src, gp: !i, w: src.w * k, h: src.h * k, width: src.w * k + side * 2 }];
  });
  if (!pieces.length) return null;
  const width = row ? pieces.reduce((sum, p) => sum + p.width, 0) + pad * (pieces.length - 1) : Math.max(...pieces.map(p => p.width));
  const groupHeight = row ? height : pieces.length * (height + pad) - pad;
  const fit = Math.min(1, maxWidth / width, area.h / groupHeight);
  const factor = align === "center" ? 0.5 : align === "right" ? 1 : 0;
  const rect = { x: area.x + (area.w - width * fit) * factor, y: area.y, w: width * fit, h: groupHeight * fit };
  return {
    rect,
    draw(ctx: any) {
      ctx.save();
      ctx.translate(rect.x, rect.y);
      ctx.scale(fit, fit);
      let cursor = 0;
      for (const p of pieces) {
        const x = row ? cursor : (width - p.width) * factor;
        const y = row ? 0 : cursor;
        const stroke = p.gp && theme.id !== "green" ? 0 : 2 * scale;
        const inset = stroke / 2;
        cardPath(ctx, { x: x + inset, y: y + inset, w: p.width - stroke, h: height - stroke },
          Math.min(brand.radius.l * scale, height / 2, p.width / 2) - inset, brand.radius.smoothing);
        ctx.fillStyle = p.gp ? brand.colors.primary : (isLight(env, p.img, p.src) ? BG_THEMES.dark.bg : BG_THEMES.light.bg);
        ctx.fill();
        if (stroke) {
          ctx.lineWidth = stroke;
          ctx.strokeStyle = theme.text;
          ctx.stroke();
        }
        const b = p.src;
        ctx.drawImage(p.img, b.x, b.y, b.w, b.h, x + side, y + (height - p.h) / 2, p.w, p.h);
        cursor += (row ? p.width : height) + pad;
      }
      ctx.restore();
    },
  };
}
