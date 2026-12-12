import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { colorFamily, contrastPairs, hexToRgb, isHex, rgbToCmyk, type BrandTokens } from "@gp/core";
import { STATIC, assetUrl, brandFileUrl, fetchAssets, fetchChanges, logoPngUrl, putFile, type LogoItem } from "../api";
import { GlassCube } from "../components/GlassCube";
import { CornerDemo, MaterialDemo } from "../components/MaterialDemo";
import { useBrand, useDesigner } from "../context";
import { FileEditor } from "../components/FileEditor";
import { useLive } from "../live";
import { useToast } from "../toast";

const SECTIONS = [
  ["essence", "Суть"],
  ["logo", "Логотип"],
  ["colors", "Цвета"],
  ["type", "Типографика"],
  ["shape", "Сетка и формы"],
  ["materials", "Материалы"],
  ["three-d", "3D и иллюстрации"],
  ["icons", "Иконки и эмодзи"],
  ["voice", "Тон"],
  ["formats", "Форматы"],
  ["examples", "Примеры"],
  ["changelog", "Журнал"],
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
      {children}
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
  const t = brand.tokens;
  const editBtn = (name: string, title: string, initial: unknown) =>
    designer ? (
      <button className="btn" onClick={() => setEditor({ name, title, initial })}>
        Править {title}
      </button>
    ) : null;

  return (
    <div className="page">
      <div className="page-head hero">
        <GlassCube />
        <div>
          <span className="eyebrow">GamePush · Brand Hub</span>
          <h1>Бренд</h1>
        </div>
        {designer && (
          <button className="btn primary" onClick={() => setEditor({ name: "tokens", title: "brand.json", initial: t })}>
            Править brand.json
          </button>
        )}
      </div>

      <nav className="subnav">
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#/brand`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
            {label}
          </a>
        ))}
      </nav>

      <Essence />
      <Logos edit={editBtn("logos", "logos.json", brand.logos)} />
      <Colors />
      <Typography />
      <Shape />
      <Materials />

      <Section id="three-d" title="3D и иллюстрации" hint="Стиль 3D-объектов, правила света и ракурса.">
        <p className="placeholder">Появится после утверждения 3D-стиля. Готовые объекты уже можно складывать в «Ассеты» → «3D-объекты».</p>
      </Section>
      <IconsSection />

      <Voice edit={editBtn("voice", "voice.md", brand.voice)} glossaryEdit={editBtn("glossary", "glossary.json", brand.glossary)} />
      <Formats edit={editBtn("formats", "formats.json", brand.formats)} />

      <Section id="examples" title="Примеры применения" hint="Готовые посты, баннеры, обложки.">
        <p className="placeholder">Появится в фазе 2, когда заработает студия постов.</p>
      </Section>
      <Changelog />

      {editor && <FileEditor {...editor} onClose={() => setEditor(null)} />}
    </div>
  );
}

// ── Иконки и эмодзи ──────────────────────────────────────────────────────────
function IconsSection() {
  const { data } = useLive(["assets"], fetchAssets);
  const [kind, setKind] = useState<"all" | "icons" | "emoji">("all");
  const [q, setQ] = useState("");
  const all = (data ?? []).filter((a) => a.status !== "archived" && (a.category === "icons" || a.category === "emoji"));
  const items = all.filter((a) => (kind === "all" || a.category === kind) && a.name.toLowerCase().includes(q.trim().toLowerCase()));
  const count = (k: "icons" | "emoji") => all.filter((a) => a.category === k).length;
  return (
    <Section id="icons" title="Иконки и эмодзи" hint="Всё, что загружено в «Ассеты» → «Иконки» и «Эмодзи». Здесь можно найти нужное по названию.">
      {data && all.length === 0 ? (
        <p className="placeholder">Пока пусто. Загрузите файлы в «Ассеты» → «Иконки» или «Эмодзи», они появятся здесь.</p>
      ) : (
        <>
          <div className="row wrap icon-bar">
            <div className="chips seg">
              {([["all", `Все ${all.length}`], ["icons", `Иконки ${count("icons")}`], ["emoji", `Эмодзи ${count("emoji")}`]] as const).map(([id, label]) => (
                <button key={id} className={`chip ${kind === id ? "on" : ""}`} onClick={() => setKind(id)}>{label}</button>
              ))}
            </div>
            <input className="icon-search" placeholder="Поиск по названию" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="icon-grid">
            {items.map((a) => (
              <div key={a.id} className="icon-tile" title={a.name}>
                <img src={assetUrl(a.id)} alt={a.name} loading="lazy" />
                <span>{a.name.replace(/^emoji[_ -]/i, "")}</span>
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
    <Section id="essence" title="Суть бренда" hint="Миссия, позиционирование, характер и аудитория.">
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
    <Section id="logo" title="Логотип" hint={logos.note} edit={edit}>
      <div className="logo-grid">
        {logos.items.map((item) => {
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
function Swatch({ name, path, hex }: { name: string; path: string[]; hex: string }) {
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
    if (!isHex(next) || next.length === 4) return;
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
        {designer && (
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
      {groups.map(([title, items]) => (
        <div key={title} className="color-group">
          <h3>{title}</h3>
          <div className="swatches">
            {items.map(([name, path, hex]) => <Swatch key={path.join(".")} name={name} path={path} hex={hex} />)}
          </div>
        </div>
      ))}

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
    <Section id="type" title="Типографика" hint="Шрифты подключаются локальными файлами из brand/fonts.">
      <div className="fonts">
        {fonts.map(([label, f]) => (
          <div key={label} className="card font-card">
            <span className="label">{label}</span>
            <div className="font-name" style={{ fontFamily: `"${f.family}"`, fontWeight: f.weights[f.weights.length - 1] }}>{f.family}</div>
            <div className="font-sample" style={{ fontFamily: `"${f.family}"`, fontWeight: f.weights[0] }}>
              Аа Бб Вв Гг Дд 0123456789<br />Aa Bb Cc Dd Ee Ff Gg &amp; «» — №
            </div>
            <span className="muted">Начертания: {f.weights.join(", ")}{f.file ? "" : " · файл не подключён, будет системный запасной"}</span>
          </div>
        ))}
      </div>

      <h3>Шкала размеров</h3>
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
      <p className="muted">Corner smoothing (как у iOS): {t.radius.smoothing}. В превью ниже обычные скругления, плавные углы применятся при рендере постов в фазе 4.</p>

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
function Materials() {
  const { tokens: t } = useBrand();
  const f = t.glass.fluted;
  const fr = t.glass.frosted;
  return (
    <Section id="materials" title="Материалы и эффекты" hint="Рецепты стекла и фона. Превью рисуется тем же кодом, что и посты: поменяли число в brand.json, поменялись и превью, и готовые картинки.">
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
      <p className="muted small">Удобный редактор размеров и безопасных зон: <a href="#/templates/formats">Шаблоны → Форматы</a>.</p>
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
    <Section id="changelog" title="Журнал изменений" hint="Кто, когда и что поменял в бренде.">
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
    </Section>
  );
}

// чтобы colorFamily не считался неиспользуемым при tree-shaking в dev
void colorFamily;
export type { BrandTokens };
