import { useState, type ReactNode } from "react";

/** Сворачиваемая секция панели; открыта она или нет, запоминается в браузере */
export function Section({ id, title, meta, aside, defaultOpen = true, children }: { id: string; title: string; meta?: string; aside?: ReactNode; defaultOpen?: boolean; children?: ReactNode }) {
  const key = `gp.fsec.${id}`;
  const [open, setOpen] = useState(() => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? defaultOpen : v === "1";
    } catch {
      return defaultOpen;
    }
  });
  const toggle = () =>
    setOpen((o) => {
      try { localStorage.setItem(key, o ? "0" : "1"); } catch { /* без сохранения */ }
      return !o;
    });
  const has = Boolean(children);
  return (
    <section className={`fsec ${open && has ? "open" : ""}`}>
      <header className="fsec-head">
        <button className="fsec-title" onClick={toggle} aria-expanded={open && has} disabled={!has}>
          <i className="fsec-dot" />
          <span>{title}</span>
          {meta && <em>{meta}</em>}
          {has && <b className="fsec-chev" aria-hidden />}
        </button>
        {aside}
      </header>
      {open && has && <div className="fsec-body">{children}</div>}
    </section>
  );
}

/** Переключатель из нескольких вариантов, выбран один */
export function Seg<T extends string | null>({ value, options, onChange, title }: { value: T; options: [T, string][]; onChange: (v: T) => void; title?: string }) {
  return (
    <div className="segs" role="radiogroup" title={title}>
      {options.map(([id, label]) => (
        <button key={String(id)} role="radio" aria-checked={value === id} className={value === id ? "on" : ""} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="sw-row" title={hint}>
      <span>
        <b>{label}</b>
      </span>
      <input type="checkbox" className="sw" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

