/**
 * Общие контролы размещения картинки на посте: слот 3x3 или свободная точка,
 * размер, цвет (abstract), слой, поворот, прозрачность, отражение.
 * Используют и доп. картинки (ExtrasPanel), и основной объект (FieldsForm).
 */
import { Icon } from "../components/Icon";
import { useState } from "react";
import { useBrand } from "../context";
import { DECOR_SLOT_TITLES, posToScale, scaleToPos, type DecorColor, type DecorSlot } from "@gp/core";
import { Seg, Toggle } from "../components/ui";
import { ColorDots } from "../components/ColorDots";
import { SlotGrid } from "../components/SlotGrid";

interface RangeProps {
  icon: "moveX" | "moveY" | "scale" | "rotate" | "opacity" | "duration";
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show?: string;
  onChange: (v: number) => void;
  reset?: () => void;
  format?: string;
}

export function Range({ icon, label, value, min, max, step, show = Math.round(value * 100) + "%", onChange, reset, format }: RangeProps) {
  const hint = reset ? label + " · Двойной щелчок для сброса" : label;
  return (
    <div className="adjust-row">
      <span className="adjust-icon" title={label}>{format ?? <Icon name={icon} />}</span>
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={show}
        title={hint} onChange={e => onChange(Number(e.target.value))} onDoubleClick={reset} />
      {reset
        ? <button type="button" className="adjust-value" title={"Сбросить · " + label} aria-label={"Сбросить · " + label} onClick={reset}>{show}</button>
        : <span className="adjust-value">{show}</span>}
    </div>
  );
}

/** Ползунок масштаба на логарифмической шкале: значение по умолчанию (center) стоит посередине. В данных хранится само значение. */
export function LogRange({ label, value, min, max, center, onChange }: Pick<RangeProps, "label" | "value" | "min" | "max" | "onChange"> & { center: number }) {
  const scale = { min: Math.min(min, center * 0.5), center, max: Math.max(max, center * 2) };
  return <Range icon="scale" label={label} min={0} max={1} step={0.005} value={scaleToPos(value, scale)}
    show={Math.round(value * 100) + "%"} onChange={pos => onChange(posToScale(pos, scale))} reset={() => onChange(center)} />;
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
      <Range icon="rotate" label="Поворот" value={v.rotate ?? 0} min={-180} max={180} step={1} show={`${v.rotate ?? 0}°`} onChange={(rotate) => patch({ rotate })} />
      <Range icon="opacity" label="Прозрачность" value={v.opacity ?? 1} min={0.1} max={1} step={0.05} show={`${Math.round((v.opacity ?? 1) * 100)}%`} onChange={(opacity) => patch({ opacity })} />
      <Toggle label="Отразить" checked={!!v.flip} onChange={(flip) => patch({ flip })} />
    </>
  );
}

/** Положение на посте: сетка слота или свободные координаты + размер + цвет + слой + fx. */
export function PlaceRows({ v, patch, showColor, showFront }: { v: PlaceValue; patch: (p: Partial<PlaceValue>) => void; showColor?: boolean; showFront?: boolean }) {
  return (
    <>
      <LogRange label="Размер" value={v.size ?? 0.6} min={0.05} max={2.5} center={0.6} onChange={(size) => patch({ size })} />
      {v.slot ? (
        <div className="xrow-body" title={`${DECOR_SLOT_TITLES[v.slot]}.${showColor ? " Крайние слоты примыкают к краю кадра. Размер считается от короткой стороны." : ""}`}>
          <SlotGrid abstract={!!showColor} value={v.slot} onChange={(slot) => patch({ slot })} />
        </div>
      ) : (
        <>
          <Range icon="moveX" label="По горизонтали" value={v.x ?? 0.5} min={-0.2} max={1.2} step={0.005} show={`${Math.round((v.x ?? 0.5) * 100)}%`} onChange={(x) => patch({ x })} />
          <Range icon="moveY" label="По вертикали" value={v.y ?? 0.5} min={-0.2} max={1.2} step={0.005} show={`${Math.round((v.y ?? 0.5) * 100)}%`} onChange={(y) => patch({ y })} />
        </>
      )}
      {showColor && <ColorDots value={v.color} onChange={(color) => patch({ color })} />}
      {showFront && <Seg value={v.front ? "front" : "back"} options={[["back", "Под текстом"], ["front", "Поверх всего"]]} onChange={(f) => patch({ front: f === "front" })} />}
      <FxRows v={v} patch={patch} />
    </>
  );
}

export function useObjectFormats(formatIds: string[]) {
  const formats = useBrand().formats.items.filter(f => formatIds.includes(f.id));
  const [selected, select] = useState<Record<string, string>>({});
  return (key: string, overrides: Record<string, unknown> | undefined, reset: (id: string) => void) => {
    const active = formats.find(f => f.id === selected[key]);
    const id = active?.id ?? "";
    const choose = (value: string) => select(prev => ({ ...prev, [key]: value }));
    const shared = formats.filter(f => !overrides?.[f.id]);
    const controls = (
      <>
        <div className="chips" role="group" aria-label="Объект по форматам">
          <button type="button" className={!id ? "chip on" : "chip"} aria-pressed={!id} onClick={() => choose("")}>Общий</button>
          {formats.map(f => <button key={f.id} type="button" className={id === f.id ? "chip on" : "chip"}
            aria-pressed={id === f.id} onClick={() => choose(f.id)}>{f.title}{overrides?.[f.id] != null && <i className="chip-dot" />}</button>)}
        </div>
        {!active && shared.length < formats.length && (
          <span className="ff-hint">{shared.length
            ? "Общие настройки применятся здесь — " + shared.map(f => f.title).join(", ")
            : "У всех форматов свои настройки. Выберите формат для правки."}</span>
        )}
      </>
    );
    const resetButton = active && overrides?.[id] != null && (
      <button type="button" className="btn ghost small" onClick={() => reset(id)}>Вернуть общие настройки · {active.title}</button>
    );
    return { id, controls, resetButton };
  };
}
