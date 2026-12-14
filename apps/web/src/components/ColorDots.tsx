import { DECOR_COLOR_IDS, DECOR_COLOR_TITLES, DECOR_COLORS, type DecorColor } from "@gp/core";

/** Три кружка-образца цвета абстракции. Повторный клик по выбранному снимает цвет: исходный цвет ассета. */
export function ColorDots({ value, onChange }: { value: DecorColor | undefined; onChange: (v: DecorColor | undefined) => void }) {
  return (
    <div className="accent-dots">
      {DECOR_COLOR_IDS.map((k) => (
        <button
          key={k}
          className={`dot big ${value === k ? "on" : ""}`}
          title={value === k ? `${DECOR_COLOR_TITLES[k]} — нажмите ещё раз, чтобы вернуть исходный` : DECOR_COLOR_TITLES[k]}
          aria-label={DECOR_COLOR_TITLES[k]}
          style={{ background: DECOR_COLORS[k] }}
          onClick={() => onChange(value === k ? undefined : k)}
        />
      ))}
    </div>
  );
}
