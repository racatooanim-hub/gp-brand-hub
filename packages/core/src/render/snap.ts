import type { Box } from "./types";

/** Направляющие для примагничивания в тех же единицах, что и рамка. */
export interface SnapGuides {
  x: number[];
  y: number[];
}

/** Какие края тянут при изменении размера. */
export interface ResizeEdges {
  left?: boolean;
  right?: boolean;
  top?: boolean;
  bottom?: boolean;
}

export type SnapMode = "move" | { resize: ResizeEdges };

export interface SnapResult {
  rect: Box;
  /** Сработавшая вертикальная направляющая (её координата x) */
  hitX?: number;
  /** Сработавшая горизонтальная направляющая (её координата y) */
  hitY?: number;
}

/** Ближайшая направляющая к любому из кандидатов в пределах порога: возвращает сдвиг и направляющую. */
function best(candidates: number[], guides: number[], threshold: number): { d: number; guide: number } | null {
  let out: { d: number; guide: number } | null = null;
  for (const g of guides) {
    for (const c of candidates) {
      const d = g - c;
      if (Math.abs(d) <= threshold && (!out || Math.abs(d) < Math.abs(out.d))) out = { d, guide: g };
    }
  }
  return out;
}

const near = (v: number, guides: number[], threshold: number) => best([v], guides, threshold);

/**
 * Мягкое примагничивание рамки к направляющим.
 * move: левый/правый край и центр (и верх/низ/центр по Y) тянутся к ближайшей направляющей.
 * resize: примагничиваются только те края, что двигаются.
 * Всё в одних единицах — передавайте рамку, направляющие и порог в одной системе координат.
 */
export function snapRect(rect: Box, mode: SnapMode, guides: SnapGuides, threshold: number): SnapResult {
  const out: Box = { ...rect };
  const res: SnapResult = { rect: out };
  if (threshold <= 0) return res;

  if (mode === "move") {
    const x = best([out.x, out.x + out.w / 2, out.x + out.w], guides.x, threshold);
    if (x) {
      out.x += x.d;
      res.hitX = x.guide;
    }
    const y = best([out.y, out.y + out.h / 2, out.y + out.h], guides.y, threshold);
    if (y) {
      out.y += y.d;
      res.hitY = y.guide;
    }
    return res;
  }

  const e = mode.resize;
  if (e.left) {
    const s = near(out.x, guides.x, threshold);
    if (s) {
      out.x += s.d;
      out.w = Math.max(0, out.w - s.d);
      res.hitX = s.guide;
    }
  }
  if (e.right) {
    const s = near(out.x + out.w, guides.x, threshold);
    if (s) {
      out.w = Math.max(0, out.w + s.d);
      res.hitX = s.guide;
    }
  }
  if (e.top) {
    const s = near(out.y, guides.y, threshold);
    if (s) {
      out.y += s.d;
      out.h = Math.max(0, out.h - s.d);
      res.hitY = s.guide;
    }
  }
  if (e.bottom) {
    const s = near(out.y + out.h, guides.y, threshold);
    if (s) {
      out.h = Math.max(0, out.h + s.d);
      res.hitY = s.guide;
    }
  }
  return res;
}
