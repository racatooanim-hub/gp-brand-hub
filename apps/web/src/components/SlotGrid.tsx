import { DECOR_SLOTS, DECOR_SLOT_TITLES, type DecorSlot } from "@gp/core";

/** Выбор места на холсте: сетка 3 на 3, как в макете */
export function SlotGrid({ value, onChange }: { value?: DecorSlot | null; onChange: (s: DecorSlot) => void }) {
  return (
    <div className="slot-grid" role="radiogroup" aria-label="Место на холсте">
      {DECOR_SLOTS.map((s) => (
        <button key={s} type="button" role="radio" aria-checked={value === s} className={value === s ? "on" : ""} title={DECOR_SLOT_TITLES[s]} onClick={() => onChange(s)} />
      ))}
    </div>
  );
}
