import { AssetImage } from "../components/AssetImage";
import { MarkerText } from "../components/MarkerText";
import { useAssets } from "../context";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BG_THEMES, DECOR_COLORS, colorFamily, contrastPairs, DECOR_SLOT_TITLES, hexToRgb, isHex, rgbToCmyk, type BrandTokens, type DecorItem } from "@gp/core";
import { STATIC, assetUrl, brandFileUrl, fetchChanges, logoPngUrl, putFile, type LogoItem } from "../api";
import { CornerDemo, MaterialDemo } from "../components/MaterialDemo";
import { useBrand, useDesigner } from "../context";
import { moveInList, useDragReorder } from "../dnd";
import { FileEditor } from "../components/FileEditor";
import { Seg, Toggle } from "../components/ui";
import { ColorDots } from "../components/ColorDots";
import { SlotGrid } from "../components/SlotGrid";
import { AssetPicker } from "../studio/AssetPicker";
import { useLive } from "../live";
import { useToast } from "../toast";

const SECTIONS = [
  ["essence", "Суть"],
  ["materials", "Материалы"],
  ["logo", "Логотип"],
  ["colors", "Цвета"],
  ["type", "Типографика"],
  ["shape", "Сетка и формы"],
  ["decor", "Абстракции"],
  ["icons", "Иконки"],
  ["voice", "Тон"],
  ["formats", "Форматы"],
] as const;

type EditorState = { name: string; title: string; initial: unknown } | null;

function Section({ id, title, hint, children, edit }: { id: string; title: string; hint?: string; children: ReactNode; edit?: ReactNode }) {
  return (
    <section id={id} className="bsec">
      <header>
        <div>
          <h2>{title}</h2>
          {hint && <p className="muted">{hint}</p>}
        </div>
        {edit}
      </header>
      {["voice", "formats", "shape"].includes(id) ? <div className="brand-panel">{children}</div> : children}
    </section>
  );
}

function setPath<T>(obj: T, path: string[], value: unknown): T {
  const clone: any = structuredClone(obj);
  let cur = clone;
  for (const k of path.slice(0, -1)) cur = cur[k];
  cur[path[path.length - 1]] = value;
  return clone;
}

export function BrandPage() {
  const brand = useBrand();
  const designer = useDesigner();
  const [editor, setEditor] = useState<EditorState>(null);
  const { data: assets } = useAssets();
  const hasIcons = assets?.some(a => a.category === "icons" && a.status !== "archived");
  const editBtn = (name: string, title: string, initial: unknown) =>
    designer ? (
      <button className="btn" onClick={() => setEditor({ name, title, initial })}>
        Править {title}
      </button>
    ) : null;

  return (
    <div className="page hub-page brand-page">
      <div className="page-head">
        <div>
          <h1>Бренд <MarkerText>GamePush</MarkerText></h1>
        </div>
      </div>

      <nav className="subnav">
        {SECTIONS.filter(([id]) => (id !== "icons" || hasIcons) && (id !== "decor" || designer || brand.decor?.items.length)).map(([id, label]) => (
          <a key={id} href={`#/brand`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
            {label}
          </a>
        ))}
      </nav>

      <Essence />
      <Materials />
      <Logos edit={editBtn("logos", "logos.json", brand.logos)} />
      <Colors />
      <Typography />
      <Shape />
      <DecorSection />

      {hasIcons && <IconsSection />}

      <Voice edit={editBtn("voice", "voice.md", brand.voice)} glossaryEdit={editBtn("glossary", "glossary.json", brand.glossary)} />
      <Formats edit={editBtn("formats", "formats.json", brand.formats)} />

      <details className="brand-fold"><summary>Журнал изменений</summary><Changelog /></details>

      {editor && <FileEditor {...editor} onClose={() => setEditor(null)} />}
    </div>
  );
}

// ── Иконки ───────────────────────────────────────────────────────────────────
function IconsSection() {
  const { data } = useAssets();
  const [q, setQ] = useState("");
  const all = (data ?? []).filter((a) => a.status !== "archived" && a.category === "icons");
  const items = all.filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Section id="icons" title="Иконки" hint="Всё, что загружено в «Ассеты» → «Иконки». Здесь можно найти нужное по названию.">
      {data && all.length === 0 ? (
        <p className="placeholder">Пока пусто. Загрузите файлы в «Ассеты» → «Иконки», они появятся здесь.</p>
      ) : (
        <>
          <div className="row wrap icon-bar">
            <input className="icon-search" placeholder="Поиск по названию" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="icon-grid">
            {items.map((a) => (
              <div key={a.id} className="icon-tile" title={a.name}>
                <img src={assetUrl(a.id)} alt={a.name} loading="lazy" />
                <span>{a.name}</span>
              </div>
            ))}
          </div>
          {data && items.length === 0 && <p className="muted">Ничего не найдено.</p>}
        </>
      )}
    </Section>
  );
}

// ── Суть ──────────────────────────────────────────────────────────────────────
function Essence() {
  const id = useBrand().tokens.identity;
  return (
    <Section id="essence" title="Суть бренда">
      {id ? (
        <div className="essence">
          <div className="card big">
            <span className="label">Миссия</span>
            <p>{id.mission}</p>
          </div>
          <div className="card big">
            <span className="label">Позиционирование</span>
            <p>{id.positioning}</p>
          </div>
          <div className="card">
            <span className="label">Характер</span>
            <div className="chips">{id.character.map((c) => <span key={c} className="chip">{c}</span>)}</div>
          </div>
          <div className="card">
            <span className="label">Кому говорим</span>
            <ul>{id.audience.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        </div>
      ) : (
        <p className="placeholder">В brand.json нет раздела identity.</p>
      )}
    </Section>
  );
}

// ── Логотип ───────────────────────────────────────────────────────────────────
function Logos({ edit }: { edit: ReactNode }) {
  const { logos } = useBrand();
  const designer = useDesigner();
  const toast = useToast();

  async function upload(item: LogoItem, file: File) {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(`/api/brand/logos/${item.id}`, { method: "POST", body: fd });
    if (res.ok) toast(`Логотип «${item.title}» загружен`);
    else toast((await res.json().catch(() => ({}))).error ?? "Не удалось загрузить", "error");
  }

  return (
    <Section id="logo" title="Логотип" hint={logos.note?.includes("из прототипа") ? "Сохраняйте пропорции знака и фирменные цвета. Подбирайте версию под фон." : logos.note} edit={edit}>
      <div className="logo-grid">
        {logos.items.filter(item => designer || item.file).map((item) => {
          const ext = item.file?.split(".").pop()?.toLowerCase();
          return (
            <div key={item.id} className="card logo-card">
              <div className={`logo-stage ${item.bg}`}>
                {item.file ? <img src={brandFileUrl(item.file)} alt={item.title} /> : <span className="muted">Не загружено</span>}
              </div>
              <div className="logo-meta">
                <strong>{item.title}</strong>
                {item.note && <span className="muted">{item.note}</span>}
                <div className="row">
                  {item.file && ext === "svg" && <a className="btn" href={brandFileUrl(item.file)} download>SVG</a>}
                  {item.file && <a className="btn" href={logoPngUrl(item.id)} download={`gp-logo-${item.id}.png`}>PNG</a>}
                  {designer && !STATIC && (
                    <label className="btn ghost">
                      Загрузить
                      <input type="file" hidden accept=".svg,.png,.webp,.jpg,.jpeg" onChange={(e) => e.target.files?.[0] && upload(item, e.target.files[0])} />
                    </label>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="logo-rules">
        <div className="card">
          <span className="label">Охранное поле</span>
          <div className="clearspace">
            {logos.items.find((i) => i.file) && <img src={brandFileUrl(logos.items.find((i) => i.file)!.file!)} alt="" />}
          </div>
          <p>{logos.rules.clearSpace}</p>
          <p className="muted">
            Минимальный размер: {logos.rules.minSize.digitalPx} px на экране, {logos.rules.minSize.printMm} мм в печати.
          </p>
        </div>
      </div>
    </Section>
  );
}

// ── Цвета ─────────────────────────────────────────────────────────────────────
function Swatch({ name, path, hex }: { name: string; path?: string[]; hex: string }) {
  const { tokens } = useBrand();
  const designer = useDesigner();
  const toast = useToast();
  const [value, setValue] = useState(hex);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => setValue(hex), [hex]);

  const [r, g, b] = isHex(hex) ? hexToRgb(hex) : [0, 0, 0];
  const [c, m, y, k] = isHex(hex) ? rgbToCmyk(hex) : [0, 0, 0, 0];

  function commit(next: string) {
    setValue(next);
    if (!path || !isHex(next) || next.length === 4) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      putFile("tokens", setPath(tokens, path, next.toUpperCase())).catch((e: Error) => toast(e.message, "error"));
    }, 350);
  }

  return (
    <div className="swatch">
      <button
        className="swatch-color"
        style={{ background: value }}
        title="Скопировать HEX"
        onClick={() => navigator.clipboard.writeText(hex).then(() => toast(`Скопировано ${hex}`))}
      />
      <div className="swatch-info">
        <strong>{name}</strong>
        <code>{hex.toUpperCase()}</code>
        <span className="muted">RGB {r} {g} {b}</span>
        <span className="muted">CMYK ≈ {c} {m} {y} {k}</span>
        {designer && path && (
          <div className="row">
            <input type="color" value={isHex(value) && value.length === 7 ? value : "#000000"} onChange={(e) => commit(e.target.value)} />
            <input className="hex-input" value={value} onChange={(e) => commit(e.target.value)} spellCheck={false} />
          </div>
        )}
      </div>
    </div>
  );
}

const PRODUCT_NAMES: Record<string, string> = { sdk: "SDK", backend: "Бэкенд", distribution: "Дистрибуция", whiteLabel: "White Label" };
const STATUS_NAMES: Record<string, string> = { danger: "Ошибка", warning: "Предупреждение" };

function Colors() {
  const { tokens } = useBrand();
  const c = tokens.colors;
  const groups: [string, [string, string[], string][]][] = [
    ["Основные", [["Акцент", ["colors", "primary"], c.primary], ["Тёмный акцент", ["colors", "primaryDark"], c.primaryDark]]],
    ["Нейтральные", [["Фон", ["colors", "bg"], c.bg], ["Карточка", ["colors", "surface"], c.surface], ["Карточка 2", ["colors", "surface2"], c.surface2], ["Текст", ["colors", "text"], c.text], ["Приглушённый текст", ["colors", "textMuted"], c.textMuted]]],
    ["Светлая тема", [["Фон", ["colors", "light", "bg"], c.light.bg], ["Карточка", ["colors", "light", "surface"], c.light.surface], ["Текст", ["colors", "light", "text"], c.light.text]]],
    ["Продукты", Object.entries(c.product).map(([k, v]) => [PRODUCT_NAMES[k] ?? k, ["colors", "product", k], v] as [string, string[], string])],
    ["Служебные", Object.entries(c.status).map(([k, v]) => [STATUS_NAMES[k] ?? k, ["colors", "status", k], v] as [string, string[], string])],
  ];
  const pairs = contrastPairs(tokens);

  return (
    <Section id="colors" title="Цвета" hint="Клик по цвету копирует HEX. CMYK приблизительный, для печати сверяйте с типографией.">
      <div className="color-group">
        <h3>В студии постов</h3>
        <div className="swatches">
          <Swatch name="Маркер и абстракции" hex={DECOR_COLORS.green} />
          <Swatch name="Тёмный фон" hex={BG_THEMES.dark.bg} />
          <Swatch name="Светлый фон" hex={BG_THEMES.light.bg} />
          <Swatch name="Зелёный фон" hex={BG_THEMES.green.bg} />
        </div>
      </div>
      <details className="brand-fold">
      <summary>Палитра бренда и продуктов</summary>
      {groups.map(([title, items]) => (
        <div key={title} className="color-group">
          <h3>{title}</h3>
          <div className="swatches">
            {items.map(([name, path, hex]) => <Swatch key={path.join(".")} name={name} path={path} hex={hex} />)}
          </div>
        </div>
      ))}

      </details>
      <details className="pairs-box">
      <summary>Пары и контраст</summary>
      <div className="pairs">
        {pairs.map((p) => (
          <div key={p.label} className="pair">
            <div className="pair-sample" style={{ background: p.bg, color: p.fg }}>Aa</div>
            <div className="pair-info">
              <strong>{p.label}</strong>
              <span className="muted">{p.fg.toUpperCase()} на {p.bg.toUpperCase()}</span>
            </div>
            <div className="pair-score">
              <span className="ratio">{p.ratio.toFixed(2)}:1</span>
              <span className={`badge ${p.aaa ? "ok" : p.aa ? "ok" : p.aaLarge ? "warn" : "bad"}`}>
                {p.aaa ? "AAA" : p.aa ? "AA" : p.aaLarge ? "только крупный" : "не проходит"}
              </span>
            </div>
          </div>
        ))}
      </div>
      </details>
    </Section>
  );
}

// ── Типографика ───────────────────────────────────────────────────────────────
const CASE_NAMES: Record<string, string> = { sentence: "Как в предложении: только первая буква заглавная", upper: "Капслок", title: "Каждое слово с заглавной" };

function Typography() {
  const { tokens: t } = useBrand();
  const fonts = [["Заголовки", t.fonts.display], ["Основной текст", t.fonts.text], ["Моноширинный", t.fonts.mono]] as const;
  return (
    <Section id="type" title="Типографика">
      <div className="fonts">
        {fonts.map(([label, f]) => (
          <div key={label} className="card font-card">
            <span className="label">{label}</span>
            <div className="font-name" style={{ fontFamily: `"${f.family}"`, fontWeight: f.weights[f.weights.length - 1] }}>{f.family}</div>
            <div className="font-sample" style={{ fontFamily: `"${f.family}"`, fontWeight: f.weights[0] }}>
              Аа Бб Вв Гг Дд 0123456789<br />Aa Bb Cc Dd Ee Ff Gg &amp; «» — №
            </div>
            <span className="muted">Начертания: {f.weights.join(", ")}{f.file || f.files?.length ? "" : " · системный шрифт"}</span>
          </div>
        ))}
      </div>

      <details className="brand-fold">
      <summary>Шкала размеров</summary>
      <div className="scale">
        {[...t.type.scale].reverse().map((px) => (
          <div key={px} className="scale-row">
            <span className="px">{px}</span>
            <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: Math.min(px, 108), lineHeight: t.type.lineHeight, letterSpacing: `${t.type.tracking}em` }}>
              Новая фича в SDK
            </span>
          </div>
        ))}
      </div>

      </details>
      <div className="rules">
        <div className="card"><span className="label">Регистр</span><p>{CASE_NAMES[t.type.case] ?? t.type.case}</p></div>
        <div className="card"><span className="label">Трекинг</span><p>{t.type.tracking} em</p></div>
        <div className="card"><span className="label">Межстрочный</span><p>{t.type.lineHeight}</p></div>
        <div className="card"><span className="label">Правила набора</span>
          <ul>
            <li>Кавычки «ёлочки», внутри «„лапки“»</li>
            <li>Неразрывный пробел после предлогов и союзов</li>
            <li>Длинное тире с пробелами: слово — слово</li>
            <li>Переносы слов в заголовках не ставим</li>
          </ul>
        </div>
      </div>
    </Section>
  );
}

// ── Сетка и формы ─────────────────────────────────────────────────────────────
function Shape() {
  const { tokens: t } = useBrand();
  const radii = [["S", t.radius.s], ["M", t.radius.m], ["L", t.radius.l], ["XL", t.radius.xl]] as const;
  return (
    <Section id="shape" title="Сетка и формы" hint="Отступы, скругления и толщина обводок.">
      <h3>Скругления</h3>
      <div className="radii">
        {radii.map(([n, r]) => (
          <div key={n} className="radius-item">
            <div className="radius-box" style={{ borderRadius: r }} />
            <strong>{n}</strong><span className="muted">{r} px</span>
          </div>
        ))}
      </div>

      {t.grid && (
        <>
          <h3>Шкала отступов</h3>
          <div className="spacing">
            {t.grid.spacing.map((s) => (
              <div key={s} className="spacing-row"><span className="px">{s}</span><i style={{ width: s * 3 }} /></div>
            ))}
          </div>
          <h3>Толщина обводок</h3>
          <div className="strokes">
            {t.grid.strokes.map((s) => (
              <div key={s} className="stroke-row"><span className="px">{s} px</span><i style={{ height: s }} /></div>
            ))}
          </div>
        </>
      )}
    </Section>
  );
}

// ── Материалы ─────────────────────────────────────────────────────────────────
const geometryPreviews: Record<string, string[]> = {
  backgrounds: ["Арка · светлый", "Фокус · тёмный", "Диагональ · светлый"],
  abstract: ["Арка", "Орбиты", "Три ступени"],
};

function Materials() {
  const { tokens: t } = useBrand();
  const { data } = useAssets();
  const collections = [
    ["3d", "3D-объекты", "Выберите один объект по смыслу поста. В сторис оставьте место для заголовка."],
    ["backgrounds", "Фоны", "Для парных фонов включите автоподбор темы. Масштаб и сдвиг настройте для каждого формата."],
    ["abstract", "Абстракции", "Привязывайте линии к краю кадра. Цвет и положение можно менять в студии."],
  ] as const;
  const f = t.glass.fluted;
  const fr = t.glass.frosted;
  return (
    <Section id="materials" title="Материалы" edit={<a className="btn" href="#/studio">Открыть студию →</a>}>
      <div className="brand-library">
        {collections.map(([category, label, description]) => {
          const items = data?.filter(a => a.status !== "archived" && a.category === category) ?? [];
          const motifs = geometryPreviews[category];
          const previews = motifs
            ? items.filter(a => a.name.startsWith("Геометрия")).sort((a, b) => {
                const rank = (name: string) => {
                  const index = motifs.findIndex(m => name.endsWith("· " + m));
                  return index < 0 ? motifs.length : index;
                };
                return rank(a.name) - rank(b.name);
              })
            : items;
          return (
            <a key={category} href={"#/assets/" + category}>
              <div className={"brand-samples samples-" + category}>
                {previews.slice(0, 3).map(a => <AssetImage key={a.id} id={a.id} category={category} alt="" />)}
                {!previews.length && <span>{data ? "Открыть библиотеку" : "Загрузка…"}</span>}
              </div>
              <strong>{label} <span aria-hidden>↗</span></strong>
              <p>{description}</p>
            </a>
          );
        })}
      </div>
      <details className="brand-fold">
      <summary>Стекло, зерно и скругления</summary>
      <div className="materials">
        <div className="material">
          <MaterialDemo kind="frosted" label="Матовое стекло" />
          <dl>
            <dt>Заливка</dt><dd>{fr.fill}</dd>
            <dt>Размытие</dt><dd>{fr.blur} px</dd>
            <dt>Обводка</dt><dd>{fr.strokeWidth} px, градиент {fr.stroke.angle}°</dd>
            <dt>Шум</dt><dd>{fr.noise}</dd>
          </dl>
        </div>
        <div className="material">
          <MaterialDemo kind="fluted" label="Рифлёное стекло" />
          <dl>
            <dt>Ширина рёбер</dt><dd>{f.ribWidth} px</dd>
            <dt>Угол</dt><dd>{f.ribAngle}°</dd>
            <dt>Искажение</dt><dd>{f.distortion}</dd>
            <dt>Размытие</dt><dd>{f.blur} px</dd>
            <dt>Блик</dt><dd>{f.highlight}</dd>
          </dl>
        </div>
        <div className="material">
          <div className="stage-art grain" style={{ ["--grain-opacity" as string]: t.effects.grain }}>
            <div className="grain-label">Зерно</div>
          </div>
          <dl>
            <dt>Зерно</dt><dd>{t.effects.grain}</dd>
            <dt>Свечение</dt><dd>{t.effects.glowAllowed ? "разрешено" : "запрещено"}</dd>
            <dt>Фон по умолчанию</dt><dd>{t.effects.background === "glow" ? "лучи" : "пятна"}</dd>
          </dl>
        </div>
        <div className="material wide">
          <CornerDemo />
          <dl>
            <dt>Скругления</dt><dd>S {t.radius.s}, M {t.radius.m}, L {t.radius.l}, XL {t.radius.xl} px</dd>
            <dt>Сглаживание</dt><dd>{t.radius.smoothing} (0 это обычная дуга, 1 максимально плавный переход, как в iOS)</dd>
          </dl>
        </div>
      </div>
      </details>
    </Section>
  );
}

// ── Абстракции (общий набор для постов) ──────────────────────────────────────
const newDecorId = () => Math.random().toString(36).slice(2, 8);

function DecorSection() {
  const brand = useBrand();
  const designer = useDesigner();
  const toast = useToast();
  const [picker, setPicker] = useState(false);
  const { data: assets } = useAssets();
  const cats = useMemo(() => Object.fromEntries((assets ?? []).map((a) => [a.id, a.category])), [assets]);
  const [items, setItems] = useState<DecorItem[]>(brand.decor?.items ?? []);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!dirty.current) setItems(brand.decor?.items ?? []);
  }, [brand.decor]);

  const commit = (next: DecorItem[]) => {
    dirty.current = true;
    setItems(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      putFile("decor", { note: brand.decor?.note, items: next })
        .then(() => { dirty.current = false; })
        .catch((e: Error) => { dirty.current = false; toast(e.message, "error"); });
    }, 350);
  };

  const patch = (id: string, p: Partial<DecorItem>) => commit(items.map((i) => (i.id === id ? { ...i, ...p } : i)));
  const remove = (id: string) => commit(items.filter((i) => i.id !== id));
  const add = (assetId: string | null) => {
    setPicker(false);
    if (assetId) commit([...items, { id: newDecorId(), assetId, slot: "bl", size: 0.32, layer: "back" }]);
  };
  const dnd = useDragReorder((from, to) => commit(moveInList(items, from, to)), designer);

  if (!designer && !items.length) return null;
  return (
    <Section
      id="decor"
      title="Абстракции"
      hint={brand.decor?.note ?? "Общий набор абстрактных элементов: они встают в одни и те же места во всех постах серии (сетка 5 × 5 с привязкой к краям кадра). В посте каждый элемент можно выключить или сдвинуть."}
    >
      {items.length === 0 && <p className="placeholder">Пока пусто. Загрузите абстрактные элементы в «Ассеты» → «Абстрактные элементы» и добавьте их здесь{designer ? "" : " (нужен режим дизайнера)"}.</p>}
      {items.map((it, i) => {
        const p = dnd.item(i);
        return (
          <div key={it.id} {...p} className={`xrow ${p.className} ${it.enabled === false ? "off" : ""}`}>
            <div className="xrow-head">
              <img src={assetUrl(it.assetId)} alt="" />
              {designer ? <input value={it.title ?? ""} placeholder="Название" onChange={(e) => patch(it.id, { title: e.target.value })} /> : <strong>{it.title || "Абстракция"}</strong>}
              {designer && (
                <>
                  <input type="checkbox" className="sw" checked={it.enabled !== false} onChange={(e) => patch(it.id, { enabled: e.target.checked })} aria-label="Включена" title="Показывать в постах" />
                  <button className="btn ghost small" onClick={() => remove(it.id)}>Убрать</button>
                </>
              )}
            </div>
            {designer ? (
              <div className="xrow-body">
                <SlotGrid value={it.slot} onChange={(slot) => patch(it.id, { slot })} />
                <div className="xrow-side">
                  <div className="ff">
                    <div className="ff-head"><span className="ff-label">Размер</span><span className="ff-value">{Math.round(it.size * 100)}%</span></div>
                    <input type="range" min={0.1} max={2} step={0.01} value={it.size} onChange={(e) => patch(it.id, { size: Number(e.target.value) })} />
                  </div>
                  <div className="ff">
                    <div className="ff-head"><span className="ff-label">Прозрачность</span><span className="ff-value">{Math.round((it.opacity ?? 1) * 100)}%</span></div>
                    <input type="range" min={0.1} max={1} step={0.05} value={it.opacity ?? 1} onChange={(e) => patch(it.id, { opacity: Number(e.target.value) })} />
                  </div>
                  <Seg value={it.layer ?? "back"} options={[["back", "Под текстом"], ["front", "Поверх"]]} onChange={(v) => patch(it.id, { layer: v as "back" | "front" })} />
                  {cats[it.assetId] === "abstract" && <ColorDots value={it.color} onChange={(color) => patch(it.id, { color })} />}
                  <Toggle label="Отразить" checked={!!it.flip} onChange={(flip) => patch(it.id, { flip })} />
                </div>
              </div>
            ) : (
              <small className="ff-hint">{DECOR_SLOT_TITLES[it.slot]}, {Math.round(it.size * 100)}%{it.layer === "front" ? ", поверх текста" : ""}{it.enabled === false ? ", выкл." : ""}</small>
            )}
          </div>
        );
      })}
      {designer && !STATIC && (
        <div className="xrow-add">
          <button className="btn" onClick={() => setPicker(true)}>+ Добавить из ассетов</button>
        </div>
      )}
      {picker && <AssetPicker title="Абстрактный элемент" category="abstract" formatIds={[]} value={null} onPick={add} onClose={() => setPicker(false)} />}
    </Section>
  );
}

// ── Тон и словарь ─────────────────────────────────────────────────────────────
function inline(s: string): ReactNode {
  return s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>));
}

/** Минимальный рендер markdown: заголовки, цитаты, списки, таблицы, абзацы. */
function Markdown({ text }: { text: string }) {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    if (l.startsWith("## ")) out.push(<h3 key={i}>{l.slice(3)}</h3>);
    else if (l.startsWith("> ")) out.push(<blockquote key={i}>{inline(l.slice(2))}</blockquote>);
    else if (l.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith("- ")) items.push(lines[i++].slice(2));
      i--;
      out.push(<ul key={i}>{items.map((it, k) => <li key={k}>{inline(it)}</li>)}</ul>);
    } else if (l.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        if (!/^\|[\s-|]+\|$/.test(lines[i])) rows.push(lines[i].split("|").slice(1, -1).map((c) => c.trim()));
        i++;
      }
      i--;
      out.push(
        <table key={i} className="table"><thead><tr>{rows[0].map((c, k) => <th key={k}>{c}</th>)}</tr></thead>
          <tbody>{rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table>,
      );
    } else out.push(<p key={i}>{inline(l)}</p>);
  }
  return <div className="md">{out}</div>;
}

function Voice({ edit, glossaryEdit }: { edit: ReactNode; glossaryEdit: ReactNode }) {
  const { voice, glossary } = useBrand();
  return (
    <Section id="voice" title="Тон коммуникации" hint="Как пишем и как называем вещи." edit={<div className="row">{edit}{glossaryEdit}</div>}>
      <Markdown text={voice} />
      <h3>Словарь терминов</h3>
      <table className="table">
        <thead><tr><th>По-русски</th><th>По-английски</th><th>Заметка</th></tr></thead>
        <tbody>{glossary.terms.map((g) => <tr key={g.ru}><td>{g.ru}</td><td>{g.en}</td><td className="muted">{g.note}</td></tr>)}</tbody>
      </table>
    </Section>
  );
}

// ── Форматы ───────────────────────────────────────────────────────────────────
function Formats({ edit }: { edit: ReactNode }) {
  const { formats } = useBrand();
  return (
    <Section id="formats" title="Форматы" hint={formats.note} edit={edit}>
      <p className="muted small"><a href="#/templates/formats">Размеры и безопасные зоны →</a></p>
      <table className="table">
        <thead><tr><th>Формат</th><th>Размер</th><th>Безопасная зона</th><th>Мин. кегль</th><th>Видео</th><th>UI площадки</th></tr></thead>
        <tbody>
          {formats.items.map((f) => (
            <tr key={f.id}>
              <td><strong>{f.title}</strong><br /><span className="muted">{f.use}</span></td>
              <td>{f.width ? `${f.width} × ${f.height}` : <span className="badge warn">уточнить</span>}</td>
              <td>{f.safe ? `${f.safe.top} / ${f.safe.right} / ${f.safe.bottom} / ${f.safe.left}` : "—"}</td>
              <td>{f.minFont ?? "—"}</td>
              <td>{f.video ? `${f.video.minSec}–${f.video.maxSec} с` : "—"}</td>
              <td className="muted">{f.platformUi}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

// ── Журнал ────────────────────────────────────────────────────────────────────
function Changelog() {
  const { data } = useLive(["brand", "assets"], fetchChanges);
  return (
    <div id="changelog">
      {!data?.length ? (
        <p className="placeholder">Пока записей нет. Первая появится после правки бренда или загрузки ассета.</p>
      ) : (
        <ul className="changes">
          {data.map((c, i) => (
            <li key={i}>
              <time>{new Date(c.ts).toLocaleString("ru-RU", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
              <span>{c.summary}</span>
              <em className="muted">{c.who}</em>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// чтобы colorFamily не считался неиспользуемым при tree-shaking в dev
void colorFamily;
export type { BrandTokens };
