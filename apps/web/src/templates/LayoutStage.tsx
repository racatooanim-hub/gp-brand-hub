import { useEffect, useMemo, useRef, useState } from "react";
import { elementLabel, layoutGeometry, safeRect, type Box, type FormatItem, type Layout, type PostData, type Template } from "@gp/core";
import { useBrand } from "../context";
import { PostCanvas } from "../studio/PostCanvas";
import type { DrawArgs } from "../studio/browser";

interface Props {
  template: Template;
  layout: Layout;
  format: FormatItem;
  data: PostData;
  logos: DrawArgs["logos"];
  ready: boolean;
  /** Максимальная ширина сцены на экране */
  maxWidth: number;
  maxHeight: number;
  selected: number | null;
  onSelect: (i: number | null) => void;
  /** Новая рамка слоя после перетаскивания (в долях родителя) */
  onBox: (i: number, box: Box) => void;
  editable: boolean;
}

type Drag = { i: number; mode: "move" | "resize"; x0: number; y0: number; box0: Box; box: Box; baseW: number; baseH: number };

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Холст формата и поверх него рамки слоёв: выбрать, перетащить, потянуть за угол. */
export function LayoutStage({ template, layout, format, data, logos, ready, maxWidth, maxHeight, selected, onSelect, onBox, editable }: Props) {
  const brand = useBrand();
  const W = format.width ?? 1080;
  const H = format.height ?? 1080;
  const scale = Math.min(maxWidth / W, maxHeight / H, 1);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;

  // Во время перетаскивания холст не перерисовываем: рамки двигаются сразу, пост догоняет после отпускания
  const live = useMemo(() => {
    if (!drag) return layout;
    return { ...layout, elements: layout.elements.map((el, i) => (i === drag.i ? { ...el, box: drag.box } : el)) } as Layout;
  }, [layout, drag]);
  const geo = useMemo(() => layoutGeometry(live, format), [live, format]);
  const safe = safeRect(format);
  const previewTemplate = useMemo(() => ({ ...template, layouts: { ...template.layouts, [format.id]: layout } }), [template, layout, format.id]);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = (e.clientX - d.x0) / (d.baseW * scale);
      const dy = (e.clientY - d.y0) / (d.baseH * scale);
      const b = d.box0;
      const box = d.mode === "move" ? { ...b, x: r3(b.x + dx), y: r3(b.y + dy) } : { ...b, w: r3(Math.max(0.02, b.w + dx)), h: r3(Math.max(0.02, b.h + dy)) };
      setDrag({ ...d, box });
    };
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      if (d && JSON.stringify(d.box) !== JSON.stringify(d.box0)) onBox(d.i, d.box);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [drag !== null, scale, onBox]);

  const start = (e: React.PointerEvent, i: number, mode: Drag["mode"]) => {
    e.stopPropagation();
    e.preventDefault();
    // Снимаем фокус с поля ввода, чтобы стрелки двигали слой, а не меняли число в поле
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    onSelect(i);
    if (!editable) return;
    const g = geo[i];
    const box0 = layout.elements[i].box;
    setDrag({ i, mode, x0: e.clientX, y0: e.clientY, box0, box: box0, baseW: g.base.w || 1, baseH: g.base.h || 1 });
  };

  const px = (v: number) => `${v * scale}px`;
  const sel = selected != null ? geo[selected] : null;

  return (
    <div className="stage" style={{ width: W * scale, height: H * scale }} onPointerDown={() => onSelect(null)}>
      <PostCanvas
        ready={ready}
        label={`Раскладка ${format.title}`}
        args={{ brand: brand.tokens, template: previewTemplate, format, lang: "ru", data, images: {}, logos, assets: {}, scale, placeholders: true }}
      />
      <div className="stage-over">
        <div className="stage-safe" style={{ left: px(safe.x), top: px(safe.y), width: px(safe.w), height: px(safe.h) }} title="Безопасная зона" />
        {sel && sel.parent === "card" && (
          <div className="stage-base" style={{ left: px(sel.base.x), top: px(sel.base.y), width: px(sel.base.w), height: px(sel.base.h) }} title="Внутренняя часть карточки" />
        )}
        {live.elements.map((el, i) => {
          const g = geo[i];
          const on = selected === i;
          return (
            <div
              key={i}
              className={`stage-box t-${el.type} ${on ? "on" : ""} ${el.type === "card" && el.fit ? "fit" : ""}`}
              style={{ left: px(g.rect.x), top: px(g.rect.y), width: px(g.rect.w), height: px(g.rect.h) }}
              onPointerDown={(e) => start(e, i, "move")}
              title={elementLabel(el, template.fields)}
            >
              {on && <span className="stage-tag">{i + 1}. {elementLabel(el, template.fields)}</span>}
              {on && editable && <span className="stage-handle" onPointerDown={(e) => start(e, i, "resize")} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
