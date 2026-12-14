import { useEffect, useMemo, useRef, useState } from "react";
import { elementLabel, layoutGeometry, safeRect, snapRect, type Box, type FormatItem, type Layout, type PostData, type PxRect, type SnapGuides, type Template } from "@gp/core";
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

type Drag = { i: number; mode: "move" | "resize"; x0: number; y0: number; box0: Box; box: Box; base: PxRect; guides: SnapGuides; hitX?: number; hitY?: number };

const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** box в долях base → пиксели формата и обратно */
const toPx = (box: Box, base: PxRect): PxRect => ({ x: base.x + box.x * base.w, y: base.y + box.y * base.h, w: box.w * base.w, h: box.h * base.h });
const fromPx = (r: PxRect, base: PxRect): Box => ({ x: r3((r.x - base.x) / base.w), y: r3((r.y - base.y) / base.h), w: r3(r.w / base.w), h: r3(r.h / base.h) });

/** Направляющие в пикселях формата: края поста и безопасной зоны, центр, трети и рамки остальных слоёв. */
function buildGuides(geo: ReturnType<typeof layoutGeometry>, i: number, W: number, H: number, safe: PxRect): SnapGuides {
  const x: number[] = [0, W / 3, W / 2, (W * 2) / 3, W, safe.x, safe.x + safe.w];
  const y: number[] = [0, H / 3, H / 2, (H * 2) / 3, H, safe.y, safe.y + safe.h];
  for (const [j, g] of geo.entries()) {
    if (j === i) continue;
    x.push(g.rect.x, g.rect.x + g.rect.w / 2, g.rect.x + g.rect.w);
    y.push(g.rect.y, g.rect.y + g.rect.h / 2, g.rect.y + g.rect.h);
  }
  return { x, y };
}

/** Порог магнита в экранных пикселях */
const SNAP_PX = 6;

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
  const previewTemplate = useMemo(() => {
    const comp = data.composition && template.compositions?.find((c) => c.id === data.composition);
    // Превью рисуется из тех layouts, что сейчас правятся: композиции или основных
    return comp
      ? { ...template, compositions: template.compositions!.map((c) => (c.id === comp.id ? { ...c, layouts: { ...c.layouts, [format.id]: layout } } : c)) }
      : { ...template, layouts: { ...template.layouts, [format.id]: layout } };
  }, [template, layout, format.id, data.composition]);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = (e.clientX - d.x0) / scale;
      const dy = (e.clientY - d.y0) / scale;
      const b = toPx(d.box0, d.base);
      // Грубая позиция в пикселях формата
      const raw =
        d.mode === "move"
          ? { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }
          : { x: b.x, y: b.y, w: Math.max(0.02 * d.base.w, b.w + dx), h: Math.max(0.02 * d.base.h, b.h + dy) };
      // Мягкий магнит: Alt отключает, порог в экранных пикселях
      const s = e.altKey
        ? { rect: raw }
        : snapRect(raw, d.mode === "move" ? "move" : { resize: { right: true, bottom: true } }, d.guides, SNAP_PX / scale);
      setDrag({ ...d, box: fromPx(s.rect, d.base), hitX: s.hitX, hitY: s.hitY });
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
    setDrag({ i, mode, x0: e.clientX, y0: e.clientY, box0, box: box0, base: g.base, guides: buildGuides(geo, i, W, H, safe) });
  };

  const px = (v: number) => `${v * scale}px`;
  const sel = selected != null ? geo[selected] : null;
  const top = layout.elements.length - 1;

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
        {drag?.hitX != null && <div className="stage-guide v" style={{ left: px(drag.hitX) }} />}
        {drag?.hitY != null && <div className="stage-guide h" style={{ top: px(drag.hitY) }} />}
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
              {on && <span className="stage-tag">{top - i + 1}. {elementLabel(el, template.fields)}</span>}
              {on && editable && <span className="stage-handle" onPointerDown={(e) => start(e, i, "resize")} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
