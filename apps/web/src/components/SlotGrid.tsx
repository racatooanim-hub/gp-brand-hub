import { BASIC_SLOTS, DECOR_SLOTS, DECOR_SLOT_TITLES, type DecorSlot } from "@gp/core";

export function SlotGrid({ value, onChange, abstract = true }: { abstract?: boolean; value?: DecorSlot | null; onChange: (s: DecorSlot) => void }) {
  return (
    <div className={abstract ? "slot-grid decor-grid" : "slot-grid"} role="radiogroup" aria-label="Место на холсте">
      {(abstract ? DECOR_SLOTS : BASIC_SLOTS).map((s) => (
        <button key={s} type="button" role="radio" aria-checked={value === s} className={value === s ? "on" : ""} title={DECOR_SLOT_TITLES[s]} onClick={() => onChange(s)} />
      ))}
    </div>
  );
}
