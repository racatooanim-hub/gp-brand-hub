/**
 * Панели редактора шаблона: основное, поля, раскладка, JSON.
 * Все правки идут через mut(): копия шаблона меняется на месте и уходит в историю (Ctrl+Z).
 */
import { useEffect, useState } from "react";
import { useDragReorder } from "../dnd";
import {
  ASSET_CATEGORIES,
  ELEMENT_TYPES,
  FIELD_TYPES,
  LAYOUT_CLASSES,
  elementLabel,
  layoutClassOf,
  type Align,
  type Box,
  type Element,
  type FieldDef,
  type FieldOption,
  type FormatItem,
  type Layout,
  type Template,
  type TextItem,
} from "@gp/core";
import { useBrand } from "../context";
import { Seg, Toggle } from "../components/ui";

export type Mut = (fn: (t: Template) => void, opts?: { separate?: boolean }) => void;

// ── Мелкие поля ввода ─────────────────────────────────────────────────────────
function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="ff">
      <div className="ff-head"><span className="ff-label">{label}</span></div>
      {children}
      {hint && <small className="ff-hint">{hint}</small>}
    </div>
  );
}

function Num({ value, onChange, step = 0.005, min, max, width = 76, suffix, placeholder }: { value: number | undefined; onChange: (v: number | undefined) => void; step?: number; min?: number; max?: number; width?: number; suffix?: string; placeholder?: string }) {
  return (
    <span className="num">
      <input
        type="number"
        value={value ?? ""}
        step={step}
        placeholder={placeholder}
        min={min}
        max={max}
        style={{ width }}
        onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
      />
      {suffix && <small className="muted">{suffix}</small>}
    </span>
  );
}

const BOX_KEYS: [keyof Box, string][] = [["x", "X"], ["y", "Y"], ["w", "Ширина"], ["h", "Высота"]];

// ── Основное ──────────────────────────────────────────────────────────────────
export function MainPanel({ t, mut, formats }: { t: Template; mut: Mut; formats: FormatItem[] }) {
  const brand = useBrand();
  const presets = brand.motion?.presets ?? [];
  const aligns: [Align, string][] = [["left", "Слева"], ["center", "По центру"], ["right", "Справа"]];
  const alignOpts = t.alignOptions ?? ["left"];
  return (
    <div className="tpanel">
      <Row label="Название">
        <input value={t.title} onChange={(e) => mut((n) => void (n.title = e.target.value))} />
      </Row>
      <Row label="Описание" hint="Видит маркетолог на карточке шаблона и в студии.">
        <textarea rows={3} value={t.description} onChange={(e) => mut((n) => void (n.description = e.target.value))} />
      </Row>
      <Row label="Бренд">
        <Seg value={t.brand} options={[["gp", "GamePush"], ["conf", "GP CONF"]]} onChange={(v) => mut((n) => void (n.brand = v), { separate: true })} />
      </Row>
      <Toggle label="Показывать в студии" hint="Выключите, пока шаблон в работе: маркетолог его не увидит." checked={t.enabled !== false} onChange={(v) => mut((n) => void (n.enabled = v), { separate: true })} />

      <Row label="Форматы" hint="Для каждого формата нужна раскладка его класса или своя раскладка.">
        <div className="chips wrap">
          {formats.map((f) => {
            const on = t.formats.includes(f.id);
            const cls = layoutClassOf(f);
            const noLayout = on && !t.layouts[f.id] && !t.layouts[cls];
            return (
              <button
                key={f.id}
                className={`chip ${on ? "on" : ""} ${noLayout ? "bad" : ""}`}
                title={noLayout ? `Нет раскладки «${cls}»` : `${f.use}`}
                onClick={() => mut((n) => void (n.formats = on ? n.formats.filter((x) => x !== f.id) : formats.filter((x) => x.id === f.id || n.formats.includes(x.id)).map((x) => x.id)), { separate: true })}
              >
                {f.title}
                <small>{f.width ? `${f.width}×${f.height}` : "?"}</small>
              </button>
            );
          })}
        </div>
      </Row>

      <Row label="Выравнивание текста" hint="Какие варианты доступны в студии и какой стоит по умолчанию.">
        <div className="chips">
          {aligns.map(([id, label]) => {
            const on = alignOpts.includes(id);
            return (
              <button
                key={id}
                className={`chip ${on ? "on" : ""}`}
                onClick={() =>
                  mut((n) => {
                    const next = on ? alignOpts.filter((x) => x !== id) : aligns.map(([a]) => a).filter((a) => a === id || alignOpts.includes(a));
                    if (next.length === 0) return;
                    n.alignOptions = next;
                    if (!next.includes(n.defaultAlign ?? "left")) n.defaultAlign = next[0];
                  }, { separate: true })
                }
              >
                {label}
              </button>
            );
          })}
        </div>
        <Seg value={t.defaultAlign ?? alignOpts[0]} options={aligns.filter(([a]) => alignOpts.includes(a))} onChange={(v) => mut((n) => void (n.defaultAlign = v), { separate: true })} />
      </Row>

      <Toggle label="Можно зеркалить" hint="В широком формате и шапке письма появится выбор: объект справа или слева." checked={!!t.mirrorable} onChange={(v) => mut((n) => void (n.mirrorable = v || undefined), { separate: true })} />
      <Toggle label="Выбор акцентного цвета" hint="Цвета продуктов: SDK, бэкенд, дистрибуция и другие." checked={!!t.accent} onChange={(v) => mut((n) => void (n.accent = v), { separate: true })} />

      <Row label="Анимации" hint="Какие пресеты можно включить в студии для этого шаблона.">
        <div className="chips wrap">
          {presets.map((p) => {
            const on = (t.motion ?? []).includes(p.id);
            return (
              <button key={p.id} className={`chip ${on ? "on" : ""}`} title={p.description} onClick={() => mut((n) => void (n.motion = on ? (n.motion ?? []).filter((x) => x !== p.id) : presets.map((x) => x.id).filter((x) => x === p.id || (n.motion ?? []).includes(x))), { separate: true })}>
                {p.title}
              </button>
            );
          })}
        </div>
      </Row>

      <Row label="Фон из библиотеки" hint="Категория и теги, по которым студия подбирает фоны. Теги через запятую.">
        <div className="row">
          <select value={t.visual.background.category} onChange={(e) => mut((n) => void (n.visual.background.category = e.target.value), { separate: true })}>
            {ASSET_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <input
            value={(t.visual.background.tags ?? []).join(", ")}
            placeholder="calm, conf"
            onChange={(e) => mut((n) => void (n.visual.background.tags = e.target.value.split(",").map((s) => s.trim()).filter(Boolean)))}
          />
        </div>
      </Row>
      <Row label="Промпт визуала" hint="id промпта из раздела «Промпты» для генерации объекта или фона. Пусто: общий.">
        <input value={t.visual.prompt ?? ""} placeholder="feature-object" onChange={(e) => mut((n) => void (n.visual.prompt = e.target.value.trim() || undefined))} />
      </Row>
    </div>
  );
}

// ── Поля ──────────────────────────────────────────────────────────────────────
/** Раскладки шаблона: основная и все композиции. */
const layoutMaps = (t: Template): Template["layouts"][] => [t.layouts, ...(t.compositions ?? []).map((c) => c.layouts)];

/** Сколько раз поле упоминается в раскладках */
function fieldUses(t: Template, id: string): number {
  let n = 0;
  for (const l of layoutMaps(t).flatMap((m) => Object.values(m))) {
    for (const el of l?.elements ?? []) {
      if ("field" in el && el.field === id) n++;
      if (el.type === "object" && el.photoField === id) n++;
      if (el.type === "stack") n += el.items.filter((i) => i.field === id).length;
    }
  }
  return n;
}

function renameField(t: Template, from: string, to: string) {
  for (const l of layoutMaps(t).flatMap((m) => Object.values(m))) {
    for (const el of l?.elements ?? []) {
      if ("field" in el && el.field === from) (el as { field: string }).field = to;
      if (el.type === "object" && el.photoField === from) el.photoField = to;
      if (el.type === "stack") for (const i of el.items) if (i.field === from) i.field = to;
    }
  }
}

function dropField(t: Template, id: string) {
  t.fields = t.fields.filter((f) => f.id !== id);
  for (const map of layoutMaps(t)) {
    for (const [k, l] of Object.entries(map)) {
      if (!l) continue;
      const elements = l.elements
        .filter((el) => !("field" in el && el.field === id))
        .map((el) => {
          if (el.type === "stack") return { ...el, items: el.items.filter((i) => i.field !== id) };
          if (el.type === "object" && el.photoField === id) {
            const n = { ...el };
            delete n.photoField;
            return n;
          }
          return el;
        })
        .filter((el) => el.type !== "stack" || el.items.length > 0);
      map[k] = { ...l, elements };
    }
  }
}

const exampleText = (f: FieldDef, lang: "ru" | "en"): string => {
  const ex = f.example;
  if (ex == null) return "";
  if (typeof ex === "string") return ex;
  const v = ex[lang];
  return Array.isArray(v) ? v.join("\n") : String(v ?? "");
};

function FieldCard({ f, i, t, mut, ask, dnd }: { f: FieldDef; i: number; t: Template; mut: Mut; ask: (text: string) => Promise<boolean>; dnd: ReturnType<typeof useDragReorder> }) {
  const [open, setOpen] = useState(false);
  const [idDraft, setIdDraft] = useState(f.id);
  useEffect(() => setIdDraft(f.id), [f.id]);
  const { className: _dc, ...dragProps } = dnd.item(i);
  const drag = { className: _dc };
  const textual = f.type === "text" || f.type === "textarea" || f.type === "list";
  const uses = fieldUses(t, f.id);
  const upd = (fn: (x: FieldDef) => void, separate = false) => mut((n) => fn(n.fields[i]), { separate });

  const commitId = () => {
    const next = idDraft.trim();
    if (!next || next === f.id) return setIdDraft(f.id);
    if (t.fields.some((x) => x.id === next)) return setIdDraft(f.id);
    mut((n) => {
      renameField(n, f.id, next);
      n.fields[i].id = next;
    }, { separate: true });
  };

  const setExample = (lang: "ru" | "en", text: string) =>
    upd((x) => {
      const cur = typeof x.example === "object" && x.example ? { ...x.example } : { ru: typeof x.example === "string" ? x.example : "", en: typeof x.example === "string" ? x.example : "" };
      cur[lang] = x.type === "list" ? text.split("\n") : text;
      x.example = cur;
    });

  async function remove() {
    if (uses > 0 && !(await ask(`Поле «${f.label}» используется в раскладках (${uses}). Удалить его вместе с этими слоями и строками?`))) return;
    mut((n) => dropField(n, f.id), { separate: true });
  }

  return (
    <div className={`fcard ${open ? "open" : ""} ${drag.className}`}>
      <div className="fcard-head" {...dragProps} title="Потяните, чтобы переставить поле">
        <button className="fcard-title" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <b>{f.label || f.id}</b>
          <small className="muted">{FIELD_TYPES.find((x) => x.id === f.type)?.title} · <code>{f.id}</code>{f.maxChars ? ` · до ${f.maxChars}` : ""}{f.required ? " · обязательно" : ""}</small>
          {uses === 0 && <span className="badge warn" title="Поле не выводится ни в одной раскладке">не в раскладке</span>}
        </button>
        <button className="btn ghost icon danger" title="Удалить поле" onClick={remove}>×</button>
      </div>
      {open && (
        <div className="fcard-body">
          <div className="grid2">
            <Row label="Подпись в студии">
              <input value={f.label} onChange={(e) => upd((x) => void (x.label = e.target.value))} />
            </Row>
            <Row label="id" hint="Латиницей. При смене обновятся ссылки в раскладках.">
              <input value={idDraft} onChange={(e) => setIdDraft(e.target.value.replace(/[^a-zA-Z0-9_]/g, ""))} onBlur={commitId} onKeyDown={(e) => e.key === "Enter" && commitId()} />
            </Row>
          </div>
          <div className="grid2">
            <Row label="Тип">
              <select value={f.type} onChange={(e) => upd((x) => void (x.type = e.target.value as FieldDef["type"]), true)}>
                {FIELD_TYPES.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
            </Row>
            {textual && (
              <Row label={f.type === "list" ? "Символов в пункте" : "Лимит символов"}>
                <Num value={f.maxChars} step={1} min={1} onChange={(v) => upd((x) => void (x.maxChars = v))} />
              </Row>
            )}
            {f.type === "list" && (
              <Row label="Пунктов максимум">
                <Num value={f.maxItems} step={1} min={1} onChange={(v) => upd((x) => void (x.maxItems = v))} />
              </Row>
            )}
            {(f.type === "asset" || f.type === "photo") && (
              <Row label="Категория библиотеки">
                <select value={f.category ?? ""} onChange={(e) => upd((x) => void (x.category = e.target.value), true)}>
                  <option value="">—</option>
                  {ASSET_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </Row>
            )}
          </div>
          <Toggle label="Обязательное" checked={!!f.required} onChange={(v) => upd((x) => void (x.required = v || undefined), true)} />
          {textual && <Toggle label="Переводится" hint="Выключите для имён, цифр и ссылок: одно значение на оба языка." checked={f.translatable !== false} onChange={(v) => upd((x) => void (x.translatable = v ? undefined : false), true)} />}
          <Row label="Подсказка">
            <input value={f.hint ?? ""} onChange={(e) => upd((x) => void (x.hint = e.target.value || undefined))} />
          </Row>
          {f.type === "select" && <OptionsEditor f={f} upd={upd} />}
          {textual && (
            <div className="grid2">
              <Row label="Пример RU" hint={f.type === "list" ? "Каждый пункт с новой строки" : undefined}>
                <textarea rows={f.type === "list" ? 4 : 2} value={exampleText(f, "ru")} onChange={(e) => setExample("ru", e.target.value)} />
              </Row>
              <Row label="Пример EN">
                <textarea rows={f.type === "list" ? 4 : 2} value={exampleText(f, "en")} onChange={(e) => setExample("en", e.target.value)} />
              </Row>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OptionsEditor({ f, upd }: { f: FieldDef; upd: (fn: (x: FieldDef) => void, separate?: boolean) => void }) {
  const opts = f.options ?? [];
  const setOpt = (j: number, fn: (o: FieldOption) => void) => upd((x) => fn(x.options![j]));
  return (
    <Row label="Варианты" hint="Первый столбец: id латиницей, дальше надпись на бейдже по-русски и по-английски. Отмеченный вариант стоит по умолчанию.">
      <div className="opts">
        {opts.map((o, j) => (
          <div key={j} className="opt-row">
            <input type="radio" name={`def-${f.id}`} checked={(typeof f.example === "string" ? f.example : opts[0]?.id) === o.id} onChange={() => upd((x) => void (x.example = o.id), true)} title="По умолчанию" />
            <input value={o.id} onChange={(e) => setOpt(j, (x) => void (x.id = e.target.value.replace(/[^a-zA-Z0-9_-]/g, "")))} placeholder="id" />
            <input value={o.label.ru} onChange={(e) => setOpt(j, (x) => void (x.label.ru = e.target.value))} placeholder="RU" />
            <input value={o.label.en} onChange={(e) => setOpt(j, (x) => void (x.label.en = e.target.value))} placeholder="EN" />
            <button className="btn ghost icon danger" onClick={() => upd((x) => void x.options!.splice(j, 1), true)} title="Убрать вариант">×</button>
          </div>
        ))}
        <button className="btn ghost" onClick={() => upd((x) => void (x.options = [...(x.options ?? []), { id: `option${(x.options?.length ?? 0) + 1}`, label: { ru: "Новый вариант", en: "New option" } }]), true)}>+ Вариант</button>
      </div>
    </Row>
  );
}

export function FieldsPanel({ t, mut, ask }: { t: Template; mut: Mut; ask: (text: string) => Promise<boolean> }) {
  const dnd = useDragReorder((from, to) => mut((n) => void n.fields.splice(to, 0, n.fields.splice(from, 1)[0]), { separate: true }));
  function add() {
    mut((n) => {
      let k = n.fields.length + 1;
      while (n.fields.some((f) => f.id === `field${k}`)) k++;
      n.fields.push({ id: `field${k}`, label: "Новое поле", type: "text", maxChars: 40, example: { ru: "Текст", en: "Text" } });
    }, { separate: true });
  }
  return (
    <div className="tpanel">
      <p className="muted small">Поля, которые заполняет маркетолог. Чтобы поле появилось на картинке, добавьте его в текстовый блок или слой во вкладке «Раскладка».</p>
      {t.fields.map((f, i) => <FieldCard key={i} f={f} i={i} t={t} mut={mut} ask={ask} dnd={dnd} />)}
      <button className="btn" onClick={add}>+ Поле</button>
    </div>
  );
}

// ── Раскладка ─────────────────────────────────────────────────────────────────
const COLORS: [string, string][] = [["text", "Основной"], ["textMuted", "Серый"], ["accent", "Акцентный"], ["primary", "Зелёный"], ["white", "Белый"], ["black", "Чёрный"]];
const WEIGHTS: [string, string][] = [["", "Как у роли"], ["400", "400"], ["500", "500"], ["600", "600"], ["700", "700"], ["900", "900"]];

function firstField(t: Template, types: FieldDef["type"][]): string | null {
  return t.fields.find((f) => types.includes(f.type))?.id ?? null;
}

/** Новый слой с разумными настройками. null: в шаблоне нет подходящего поля. */
export function newElement(t: Template, layout: Layout, type: Element["type"]): Element | string {
  const hasCard = layout.elements.some((e) => e.type === "card");
  switch (type) {
    case "card":
      return { type: "card", box: { x: 0, y: 0.5, w: 1, h: 0.5 }, glass: "frosted", radius: "xl" };
    case "stack": {
      const f = firstField(t, ["text", "textarea", "list"]);
      if (!f) return "Сначала добавьте текстовое поле";
      return { type: "stack", ...(hasCard ? { parent: "card" as const } : {}), box: { x: 0, y: 0, w: 1, h: 1 }, valign: "top", gap: 0.012, items: [{ field: f, role: "display", size: { max: 0.065, min: 0.045 }, color: "text", maxLines: 2 }] };
    }
    case "object":
    case "image": {
      const f = firstField(t, ["asset"]);
      if (!f) return "Сначала добавьте поле «Картинка из библиотеки»";
      return type === "object" ? { type, field: f, box: { x: 0.25, y: 0.05, w: 0.5, h: 0.4 } } : { type, field: f, box: { x: 0, y: 0.1, w: 1, h: 0.5 }, radius: "l" };
    }
    case "rect":
      return { type: "rect", box: { x: 0, y: 0.5, w: 0.3, h: 0.006 }, color: "text", alpha: 0.2, radius: "none" };
    case "photo": {
      const f = firstField(t, ["photo"]);
      if (!f) return "Сначала добавьте поле «Фото в круге»";
      return { type: "photo", field: f, box: { x: 0.25, y: 0.05, w: 0.5, h: 0.5 } };
    }
    case "badge": {
      const f = firstField(t, ["select"]);
      if (!f) return "Сначала добавьте поле «Выбор из вариантов»";
      return { type: "badge", field: f, ...(hasCard ? { parent: "card" as const } : {}), box: { x: 0, y: 0, w: 1, h: 0.1 }, size: 0.026 };
    }
    case "logo":
      return { type: "logo", item: t.brand === "conf" ? "conf" : "primary", box: { x: 0, y: 0, w: 0.2, h: 0.07 } };
  }
}

interface LayoutPanelProps {
  t: Template;
  mut: Mut;
  layoutKey: string;
  setLayoutKey: (k: string) => void;
  selected: number | null;
  setSelected: (i: number | null) => void;
  format: FormatItem;
  formats: FormatItem[];
  toast: (text: string, kind?: "ok" | "error") => void;
  ask: (text: string) => Promise<boolean>;
  /** id выбранной композиции или null: правятся основные layouts */
  compId: string | null;
  setCompId: (id: string) => void;
}

export function LayoutPanel({ t, mut, layoutKey, setLayoutKey, selected, setSelected, format, formats, toast, ask, compId, setCompId }: LayoutPanelProps) {
  const comps = t.compositions ?? [];
  // Раскладки, которые сейчас правим: выбранной композиции или основные
  const layoutsOf = (n: Template): Template["layouts"] => (compId ? n.compositions?.find((c) => c.id === compId)?.layouts : null) ?? n.layouts;
  const maps = layoutsOf(t);
  const layout = maps[layoutKey];
  const keys = Object.keys(maps);
  const missing = LAYOUT_CLASSES.filter((c) => !maps[c.id]);
  const usedBy = (key: string) => formats.filter((f) => t.formats.includes(f.id) && (maps[f.id] ? f.id === key : layoutClassOf(f) === key));
  const titleOf = (key: string) => LAYOUT_CLASSES.find((c) => c.id === key)?.title ?? `Свой: ${formats.find((f) => f.id === key)?.title ?? key}`;
  const L = (fn: (l: Layout) => void, separate = true) => mut((n) => fn(layoutsOf(n)[layoutKey]!), { separate });

  function addLayout(key: string) {
    const src = maps[layoutKey] ?? maps.square ?? Object.values(maps)[0];
    mut((n) => void (layoutsOf(n)[key] = src ? structuredClone(src) : { elements: [] }), { separate: true });
    setLayoutKey(key);
    setSelected(null);
  }

  async function removeLayout() {
    const users = usedBy(layoutKey);
    if (!(await ask(`Удалить раскладку «${titleOf(layoutKey)}»?${users.length ? ` Ею пользуются: ${users.map((f) => f.title).join(", ")}.` : ""}`))) return;
    mut((n) => void delete layoutsOf(n)[layoutKey], { separate: true });
    setLayoutKey(keys.find((k) => k !== layoutKey) ?? "square");
    setSelected(null);
  }

  function add(type: Element["type"]) {
    if (!layout) return;
    const el = newElement(t, layout, type);
    if (typeof el === "string") return toast(el, "error");
    L((l) => void l.elements.push(el));
    setSelected(layout.elements.length);
  }

  const moveEl = (from: number, to: number) => {
    L((l) => void l.elements.splice(to, 0, l.elements.splice(from, 1)[0]));
    if (selected != null) setSelected(selected === from ? to : from < selected && selected <= to ? selected - 1 : to <= selected && selected < from ? selected + 1 : selected);
  };
  const dnd = useDragReorder(moveEl);

  return (
    <div className="tpanel">
      <Row label="Композиция" hint={comps.length ? "У шаблона несколько вариантов раскладки: маркетолог выбирает их в студии." : "У шаблона одна композиция."}>
        <div className="chips wrap">
          {comps.length === 0 ? (
            <button className="chip on" disabled>Основная</button>
          ) : (
            comps.map((c) => (
              <button key={c.id} className={`chip ${c.id === compId ? "on" : ""}`} onClick={() => { setCompId(c.id); setSelected(null); }}>
                {c.title}
                <small>{Object.keys(c.layouts).length ? Object.keys(c.layouts).join(", ") : "использует основные"}</small>
              </button>
            ))
          )}
        </div>
      </Row>

      <Row label="Раскладка" hint="Общая раскладка рисует все форматы своего класса. Своя раскладка нужна, когда один формат требует точной подгонки.">
        <div className="chips wrap">
          {keys.map((k) => (
            <button key={k} className={`chip ${k === layoutKey ? "on" : ""}`} onClick={() => { setLayoutKey(k); setSelected(null); }}>
              {titleOf(k)}
              <small>{usedBy(k).map((f) => f.title).join(", ") || "не используется"}</small>
            </button>
          ))}
        </div>
        <div className="row wrap">
          {missing.map((c) => <button key={c.id} className="btn ghost" onClick={() => addLayout(c.id)}>+ {c.title}</button>)}
          {!maps[format.id] && layoutKey !== format.id && <button className="btn ghost" onClick={() => addLayout(format.id)} title="Скопировать текущую раскладку только для этого формата">+ Своя для «{format.title}»</button>}
          {layout && <button className="btn ghost danger" onClick={removeLayout}>Удалить раскладку</button>}
        </div>
      </Row>

      {!layout ? (
        <p className="placeholder">Раскладки нет. Добавьте её кнопкой выше.</p>
      ) : (
        <>
          <Row label="Отступ внутри карточки" hint="Доля ширины формата. По умолчанию 0.045.">
            <Num value={layout.pad} placeholder="0.045" step={0.005} min={0} max={0.2} onChange={(v) => L((l) => void (l.pad = v), false)} suffix={`≈ ${Math.round((layout.pad ?? 0.045) * (format.width ?? 1080))} px`} />
          </Row>

          <Row label="Слои" hint="Верхняя строка лежит выше всех, нижняя — на дне. Слой «в карточке» берёт размеры от ближайшей карточки ниже него в списке.">
            <ol className="layers">
              {layout.elements.map((el, i) => [el, i] as const).reverse().map(([el, i]) => (
                <li key={i} {...dnd.item(i)} className={`${selected === i ? "on" : ""} ${dnd.item(i).className}`} title="Потяните, чтобы изменить порядок слоёв">
                  <button className="layer-name" onClick={() => setSelected(i)}>
                    <span className={`layer-dot t-${el.type}`} />
                    {"parent" in el && el.parent === "card" && <span className="muted">↳ </span>}
                    {elementLabel(el, t.fields)}
                  </button>
                  <button className="btn ghost icon" title="Дублировать" onClick={() => { L((l) => void l.elements.splice(i + 1, 0, structuredClone(l.elements[i]))); setSelected(i + 1); }}>⧉</button>
                  <button className="btn ghost icon danger" title="Удалить слой" onClick={() => { L((l) => void l.elements.splice(i, 1)); setSelected(null); }}>×</button>
                </li>
              ))}
            </ol>
            <div className="row wrap">
              <select value="" onChange={(e) => e.target.value && add(e.target.value as Element["type"])} aria-label="Добавить слой">
                <option value="">+ Добавить слой…</option>
                {ELEMENT_TYPES.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
            </div>
          </Row>

          {selected != null && layout.elements[selected] && (
            <ElementProps key={`${compId ?? ""}-${layoutKey}-${selected}`} t={t} el={layout.elements[selected]} format={format} hasCardAbove={layout.elements.slice(0, selected).some((e) => e.type === "card")} upd={(fn, separate) => mut((n) => fn(layoutsOf(n)[layoutKey]!.elements[selected]), { separate })} />
          )}
        </>
      )}
    </div>
  );
}

function ElementProps({ t, el, format, hasCardAbove, upd }: { t: Template; el: Element; format: FormatItem; hasCardAbove: boolean; upd: (fn: (e: Element) => void, separate?: boolean) => void }) {
  const brand = useBrand();
  const W = format.width ?? 1080;
  const fieldsOf = (types: FieldDef["type"][]) => t.fields.filter((f) => types.includes(f.type));
  const fieldSelect = (types: FieldDef["type"][]) =>
    "field" in el && (
      <Row label="Поле">
        <select value={el.field} onChange={(e) => upd((x) => void ((x as { field: string }).field = e.target.value), true)}>
          {fieldsOf(types).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </Row>
    );
  const parentToggle = el.type !== "card" && (
    <Toggle
      label="Внутри карточки"
      hint={hasCardAbove ? "Рамка считается от внутренней части карточки ниже слоя в списке." : "Ниже слоя нет карточки."}
      checked={"parent" in el && el.parent === "card"}
      onChange={(v) => upd((x) => { if (v) (x as { parent?: "card" }).parent = "card"; else delete (x as { parent?: "card" }).parent; }, true)}
    />
  );

  return (
    <div className="eprops">
      <div className="eprops-head">{elementLabel(el, t.fields)}</div>
      <Row label="Рамка" hint={`Доли от ${"parent" in el && el.parent === "card" ? "внутренней части карточки" : "безопасной зоны"}. Рамку можно тянуть мышью на превью.`}>
        <div className="box-inputs">
          {BOX_KEYS.map(([k, label]) => (
            <label key={k}>
              <small className="muted">{label}</small>
              <Num value={el.box[k]} step={0.005} onChange={(v) => upd((x) => void (x.box[k] = v ?? 0))} width={70} />
            </label>
          ))}
        </div>
      </Row>
      {parentToggle}

      {el.type === "card" && (
        <>
          <Row label="Материал по умолчанию"><Seg value={el.glass} options={[["frosted", "Матовое"], ["fluted", "Рифлёное"]]} onChange={(v) => upd((x) => void ((x as typeof el).glass = v), true)} /></Row>
          <Row label="Скругление"><Seg value={el.radius} options={[["s", "S"], ["m", "M"], ["l", "L"], ["xl", "XL"]]} onChange={(v) => upd((x) => void ((x as typeof el).radius = v), true)} /></Row>
          <Toggle label="Высота по тексту" hint="Карточка укорачивается до высоты текста внутри, рамка задаёт максимум." checked={el.fit === "content"} onChange={(v) => upd((x) => { const c = x as typeof el; if (v) { c.fit = "content"; c.anchor = c.anchor ?? "top"; } else { delete c.fit; delete c.anchor; } }, true)} />
          {el.fit === "content" && <Row label="Прижать к"><Seg value={el.anchor ?? "top"} options={[["top", "Верху"], ["middle", "Центру"], ["bottom", "Низу"]]} onChange={(v) => upd((x) => void ((x as typeof el).anchor = v), true)} /></Row>}
        </>
      )}

      {el.type === "object" && (
        <>
          {fieldSelect(["asset"])}
          <Row label="Фото внутри рамки" hint="Поле-картинка: фото встаёт «под» объект и видно на месте розового экрана ассета.">
            <select value={el.photoField ?? ""} onChange={(e) => upd((x) => { const o = x as typeof el; if (e.target.value) o.photoField = e.target.value; else delete o.photoField; }, true)}>
              <option value="">— нет —</option>
              {fieldsOf(["asset", "photo"]).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </Row>
          <Row label="Прижать объект"><Seg value={el.anchor ?? "center"} options={[["center", "По центру"], ["bottom", "К низу"], ["bottom-right", "К низу справа"]]} onChange={(v) => upd((x) => void ((x as typeof el).anchor = v === "center" ? undefined : v), true)} /></Row>
        </>
      )}
      {el.type === "image" && (
        <>
          {fieldSelect(["asset"])}
          <Row label="Скругление"><Seg value={el.radius ?? "l"} options={[["none", "0"], ["s", "S"], ["m", "M"], ["l", "L"], ["xl", "XL"]]} onChange={(v) => upd((x) => void ((x as typeof el).radius = v), true)} /></Row>
          <Row label="Верх уходит в фон" hint="Доля высоты картинки, 0 — без градиента"><Num value={el.fadeTop ?? 0} step={0.05} onChange={(v) => upd((x) => { const c = x as typeof el; if (v) c.fadeTop = v; else delete c.fadeTop; })} /></Row>
        </>
      )}
      {el.type === "rect" && (
        <>
          <Row label="Цвет"><input value={el.color} onChange={(e) => upd((x) => void ((x as typeof el).color = e.target.value))} placeholder="text, accent, surface, inverse или #HEX" /></Row>
          <Row label="Прозрачность"><Num value={el.alpha ?? 1} step={0.05} onChange={(v) => upd((x) => void ((x as typeof el).alpha = v ?? 1))} /></Row>
          <Row label="Скругление"><Seg value={el.radius ?? "s"} options={[["none", "0"], ["s", "S"], ["m", "M"], ["l", "L"], ["xl", "XL"]]} onChange={(v) => upd((x) => void ((x as typeof el).radius = v), true)} /></Row>
        </>
      )}
      {(el.type === "object" || el.type === "image" || el.type === "rect") && (
        <Toggle label="Рамка от края холста" hint="Рамка считается от всего поста, а не от безопасной зоны: элемент может упираться в край." checked={!!el.abs} onChange={(v) => upd((x) => { const c = x as typeof el; if (v) c.abs = true; else delete c.abs; }, true)} />
      )}
      {el.type === "photo" && fieldSelect(["photo"])}
      {el.type === "badge" && (
        <>
          {fieldSelect(["select"])}
          <Row label="Размер текста"><Num value={el.size} step={0.001} onChange={(v) => upd((x) => void ((x as typeof el).size = v ?? 0.026))} suffix={`≈ ${Math.round(el.size * W)} px`} /></Row>
          <Row label="Выравнивание"><Seg value={el.align ?? "left"} options={[["left", "Слева"], ["center", "По центру"]]} onChange={(v) => upd((x) => void ((x as typeof el).align = v), true)} /></Row>
        </>
      )}
      {el.type === "logo" && (
        <>
          <Row label="Логотип">
            <select value={el.item} onChange={(e) => upd((x) => void ((x as typeof el).item = e.target.value), true)}>
              {brand.logos.items.map((l) => <option key={l.id} value={l.id} disabled={!l.file}>{l.title}{l.file ? "" : " (не загружен)"}</option>)}
            </select>
          </Row>
          <Row label="Выравнивание"><Seg value={el.align ?? "left"} options={[["left", "Слева"], ["center", "По центру"], ["right", "Справа"]]} onChange={(v) => upd((x) => void ((x as typeof el).align = v), true)} /></Row>
        </>
      )}
      {el.type === "stack" && <StackProps t={t} el={el} W={W} upd={upd} />}
    </div>
  );
}

function StackProps({ t, el, W, upd }: { t: Template; el: Extract<Element, { type: "stack" }>; W: number; upd: (fn: (e: Element) => void, separate?: boolean) => void }) {
  const S = (fn: (s: typeof el) => void, separate = false) => upd((x) => fn(x as typeof el), separate);
  const textFields = t.fields.filter((f) => f.type === "text" || f.type === "textarea" || f.type === "list");
  const item = (j: number, fn: (i: TextItem) => void, separate = false) => S((s) => fn(s.items[j]), separate);
  const dnd = useDragReorder((from, to) => S((s) => void s.items.splice(to, 0, s.items.splice(from, 1)[0]), true));
  return (
    <>
      <div className="grid2">
        <Row label="По вертикали"><Seg value={el.valign} options={[["top", "Верх"], ["middle", "Центр"], ["bottom", "Низ"]]} onChange={(v) => S((s) => void (s.valign = v), true)} /></Row>
        <Row label="Между строками"><Num value={el.gap} step={0.002} min={0} onChange={(v) => S((s) => void (s.gap = v ?? 0))} suffix={`≈ ${Math.round(el.gap * W)} px`} /></Row>
      </div>
      <Row label="Строки текста" hint="Размер шрифта в долях ширины формата: текст уменьшается от максимума до минимума, пока не влезет.">
        <div className="titems">
          {el.items.map((it, j) => (
            <div key={j} className={`titem ${dnd.item(j).className}`}>
              <div {...dnd.item(j)} className="row titem-head" title="Потяните, чтобы изменить порядок строк">
                <select value={it.field} onChange={(e) => item(j, (x) => void (x.field = e.target.value), true)}>
                  {textFields.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
                <select value={it.role} onChange={(e) => item(j, (x) => void (x.role = e.target.value as TextItem["role"]), true)} title="Шрифт">
                  <option value="display">Заголовочный</option>
                  <option value="text">Текстовый</option>
                  <option value="mono">Моно</option>
                </select>
                <button className="btn ghost icon danger" disabled={el.items.length === 1} onClick={() => S((s) => void s.items.splice(j, 1), true)} title="Убрать строку">×</button>
              </div>
              <div className="titem-grid">
                <label><small className="muted">Макс.</small><Num value={it.size.max} step={0.001} onChange={(v) => item(j, (x) => void (x.size.max = v ?? x.size.max))} width={66} suffix={`${Math.round(it.size.max * W)}px`} /></label>
                <label><small className="muted">Мин.</small><Num value={it.size.min} step={0.001} onChange={(v) => item(j, (x) => void (x.size.min = v ?? x.size.min))} width={66} suffix={`${Math.round(it.size.min * W)}px`} /></label>
                <label><small className="muted">Строк</small><Num value={it.maxLines} step={1} min={1} onChange={(v) => item(j, (x) => void (x.maxLines = v))} width={52} /></label>
                <label><small className="muted">Отступ после</small><Num value={it.gapAfter} step={0.002} min={0} onChange={(v) => item(j, (x) => void (x.gapAfter = v || undefined))} width={66} /></label>
                <label><small className="muted">Цвет</small>
                  <select value={it.color} onChange={(e) => item(j, (x) => void (x.color = e.target.value), true)}>
                    {COLORS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    {!COLORS.some(([id]) => id === it.color) && <option value={it.color}>{it.color}</option>}
                  </select>
                </label>
                <label><small className="muted">Жирность</small>
                  <select value={it.weight ? String(it.weight) : ""} onChange={(e) => item(j, (x) => void (x.weight = e.target.value ? Number(e.target.value) : undefined), true)}>
                    {WEIGHTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </label>
              </div>
            </div>
          ))}
          <button className="btn ghost" onClick={() => S((s) => void s.items.push({ field: textFields[0]?.id ?? "", role: "text", size: { max: 0.038, min: 0.0335 }, color: "text", maxLines: 2 }), true)}>+ Строка</button>
        </div>
      </Row>
    </>
  );
}

// ── JSON ──────────────────────────────────────────────────────────────────────
export function JsonPanel({ t, apply }: { t: Template; apply: (next: Template) => string | null }) {
  const [text, setText] = useState(() => JSON.stringify(t, null, 2));
  const [err, setErr] = useState<string | null>(null);
  const pristine = text === JSON.stringify(t, null, 2);
  return (
    <div className="tpanel">
      <p className="muted small">Файл <code>templates/{t.id}.json</code> целиком. Применить: правка попадёт в шаблон, сохранить можно кнопкой «Сохранить».</p>
      <textarea className="json-area" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setErr(null); }} />
      {err && <p className="form-error">{err}</p>}
      <div className="row">
        <button className="btn primary" disabled={pristine} onClick={() => {
          try {
            const next = JSON.parse(text) as Template;
            setErr(apply(next));
          } catch (e) {
            setErr(`Невалидный JSON: ${(e as Error).message}`);
          }
        }}>Применить</button>
        <button className="btn ghost" disabled={pristine} onClick={() => { setText(JSON.stringify(t, null, 2)); setErr(null); }}>Как в шаблоне</button>
      </div>
    </div>
  );
}
