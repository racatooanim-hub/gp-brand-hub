import { useLayoutEffect, useRef, type ReactNode } from "react";
import { paintMarker } from "@gp/core";

export function MarkerText({ children, underline = false }: { children: ReactNode; underline?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!, cv = cvs.current!;
    const draw = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize);
      const lineHeight = cs.lineHeight === "normal" ? size * 1.2 : parseFloat(cs.lineHeight);
      const dpr = window.devicePixelRatio || 1;
      const padX = 0.3 * size;
      const padT = underline ? 0.05 * size : 0.2 * size;
      const padB = underline ? 0.6 * size : 0.4 * size;
      cv.width = Math.ceil((r.width + padX * 2) * dpr);
      cv.height = Math.ceil((r.height + padT + padB) * dpr);
      cv.style.width = `${r.width + padX * 2}px`;
      cv.style.height = `${r.height + padT + padB}px`;
      cv.style.left = `${-padX}px`;
      cv.style.top = `${-padT}px`;
      const ctx = cv.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (underline) {
        paintMarker(ctx, padX, padT + r.height + 0.28 * size, r.width, size, 0.2 * size, true, true);
      } else {
        const heading = el.closest(".hub-page h1");
        const inset = heading ? 0 : 0.06 * size;
        paintMarker(ctx, padX + inset, padT + r.height / 2 + (heading ? 0.35 : 0.3) * size,
          r.width - 2 * inset, size, heading ? 1.12 * size : Math.min(lineHeight, 0.94 * size), true, true);
      }
    };
    let raf = requestAnimationFrame(draw);
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
    ro.observe(el);
    document.fonts?.ready.then(draw).catch(() => {});
    document.fonts?.addEventListener("loadingdone", draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); document.fonts?.removeEventListener("loadingdone", draw); };
  }, [children, underline]);
  return (
    <span className={underline ? "marker-text u" : "marker-text"}>
      <canvas ref={cvs} aria-hidden />
      <span ref={ref} className="mt-inner">{children}</span>
    </span>
  );
}
