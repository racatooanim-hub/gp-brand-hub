/**
 * Общие контролы размещения картинки на посте: слот 3x3 или свободная точка,
 * размер, цвет (abstract), слой, поворот, прозрачность, отражение.
 * Используют и доп. картинки (ExtrasPanel), и основной объект (FieldsForm).
 */
import { DECOR_SLOT_TITLES, posToScale, scaleToPos, type DecorColor, type DecorSlot } from "@gp/core";
import { Seg, Toggle } from "../components/ui";
import { ColorDots } from "../components/ColorDots";
import { SlotGrid } from "../components/SlotGrid";

export function Range({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return (
    <div className="ff">
      <div className="ff-head">
        <span className="ff-label">{label}</span>
        <span className="ff-value">{show}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

/** Ползунок масштаба на логарифмической шкале: значение по умолчанию (center) стоит посередине. В данных хранится само значение. */
export function LogRange({ label, value, min, max, center, show, onChange, inline }: { label: string; value: number; min: number; max: number; center: number; show?: string; onChange: (v: number) => void; inline?: boolean }) {
  const scale = { min: Math.min(min, center * 0.5), center, max: Math.max(max, center * 2) };
  const input = (
    <input type="range" min={0} max={1} step={0.005} value={scaleToPos(value, scale)} onChange={(e) => onChange(posToScale(Number(e.target.value), scale))} onDoubleClick={() => onChange(center)} title="Двойной щелчок: вернуть по умолчанию" />
  );
  if (inline) {
    return (
      <label className="slider">
        <span>{label}</span>
        {input}
      </label>
    );
  }
  return (
    <div className="ff">
      <div className="ff-head">
        <span className="ff-label">{label}</span>
        <span className="ff-value">
          {Math.abs(value - center) > 1e-6 && <button type="button" className="link-btn" onClick={() => onChange(center)}>сбросить</button>} {show}
        </span>
      </div>
      {input}
    </div>
  );
}

export interface PlaceValue {
  slot?: DecorSlot;
  x?: number;
  y?: number;
  size?: number;
  front?: boolean;
  rotate?: number;
  opacity?: number;
  flip?: boolean;
  color?: DecorColor;
}

/** Поворот / прозрачность / отражение. */
export function FxRows({ v, patch }: { v: PlaceValue; patch: (p: Partial<PlaceValue>) => void }) {
  return (
    <>
      <Range label="Поворот" value={v.rotate ?? 0} min={-180} max={180} step={1} show={`${v.rotate ?? 0}°`} onChange={(rotate) => patch({ rotate })} />
      <Range label="Прозрачность" value={v.opacity ?? 1} min={0.1} max={1} step={0.05} show={`${Math.round((v.opacity ?? 1) * 100)}%`} onChange={(opacity) => patch({ opacity })} />
      <Toggle label="Отразить" checked={!!v.flip} onChange={(flip) => patch({ flip })} />
    </>
  );
}

/** Положение на посте: сетка слота или свободные координаты + размер + цвет + слой + fx. */
export function PlaceRows({ v, patch, showColor, showFront }: { v: PlaceValue; patch: (p: Partial<PlaceValue>) => void; showColor?: boolean; showFront?: boolean }) {
  return (
    <>
      {v.slot ? (
        <div className="xrow-body">
          <SlotGrid abstract={!!showColor} value={v.slot} onChange={(slot) => patch({ slot })} />
          <small className="ff-hint">{DECOR_SLOT_TITLES[v.slot]}. {showColor && "Крайние слоты примыкают к краю кадра. Размер считается от короткой стороны."}</small>
        </div>
      ) : (
        <>
          <Range label="По горизонтали" value={v.x ?? 0.5} min={-0.2} max={1.2} step={0.005} show={`${Math.round((v.x ?? 0.5) * 100)}%`} onChange={(x) => patch({ x })} />
          <Range label="По вертикали" value={v.y ?? 0.5} min={-0.2} max={1.2} step={0.005} show={`${Math.round((v.y ?? 0.5) * 100)}%`} onChange={(y) => patch({ y })} />
        </>
      )}
      <LogRange label="Размер" value={v.size ?? 0.6} min={0.05} max={2.5} center={0.6} show={`${Math.round((v.size ?? 0.6) * 100)}%`} onChange={(size) => patch({ size })} />
      {showColor && <ColorDots value={v.color} onChange={(color) => patch({ color })} />}
      {showFront && <Seg value={v.front ? "front" : "back"} options={[["back", "Под текстом"], ["front", "Поверх всего"]]} onChange={(f) => patch({ front: f === "front" })} />}
      <FxRows v={v} patch={patch} />
    </>
  );
}
