import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ASSET_CATEGORIES, brandVars, buildPrompt, type GenSettings, type PromptCore, type PromptDef } from "@gp/core";
import {
  STATIC, assetUrl, deletePromptApi, fetchGenerations, fetchPromptVersions, fetchProviders, fetchPrompts,
  saveCoreApi, saveGenSettings, savePromptApi, setPromptVersionImage, setPromptVersionMeta, type PromptVersion,
} from "../api";
import { GenerateModal } from "../components/GenerateModal";
import { AssetPicker } from "../studio/AssetPicker";
import { useBrand, useDesigner } from "../context";
import { useLive } from "../live";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";

type Tab = "prompts" | "journal" | "limits";
const NEW = "__new__";
const PROVIDER_LABEL: Record<string, string> = { openai: "OpenAI", gemini: "Nano Banana (Gemini)", demo: "Демо" };
const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

export function PromptsPage() {
  const [tab, setTab] = useState<Tab>("prompts");
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Промпты</h1>
          <p className="muted">Стилевое ядро бренда и промпты под задачи. Соберите запрос, скопируйте его в генератор, а лучший результат прикрепите к версии промпта.</p>
        </div>
      </div>
      {!STATIC && (
        <div className="tabs">
          {([["prompts", "Промпты"], ["journal", "Журнал генераций"], ["limits", "Лимиты и ключи"]] as [Tab, string][]).map(([id, label]) => (
            <button key={id} className={`tab ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
      )}
      {tab === "prompts" && <PromptsTab />}
      {tab === "journal" && <JournalTab />}
      {tab === "limits" && <LimitsTab />}
    </div>
  );
}

// ── Текст без переменных ─────────────────────────────────────────────────────
// В файлах промптов есть переменные: {subject}, {format_hint}, {brand.colors.bg}. Человеку они не нужны:
// {subject} и {format_hint} движок сам добавит в конец, а цвета бренда показываем значениями
// и при сохранении превращаем обратно в переменные, чтобы промпт по-прежнему следовал за brand.json.

const SERVICE_VARS = /\s*\{(subject|format_hint|refs_count)\}\s*/g;

function toPlain(text: string, vars: Record<string, string>) {
  return text
    .replace(SERVICE_VARS, " ")
    .replace(/\{(brand\.[\w.]+)\}/g, (m, k: string) => vars[k] ?? m)
    .replace(/ {2,}/g, " ")
    .replace(/ ([.,;:!?])/g, "$1")
    .trim();
}

function toStored(plain: string, original: string, vars: Record<string, string>) {
  let out = plain.trim();
  for (const [, key] of original.matchAll(/\{(brand\.[\w.]+)\}/g)) {
    const v = vars[key];
    if (v && v.length >= 3) out = out.split(v).join(`{${key}}`);
  }
  return out;
}

function versionLabel(version: number, name?: string | null, rating?: number | null) {
  return `версия ${version}${name ? ` «${name}»` : ""}${rating ? ` · ${"★".repeat(rating)}` : ""}`;
}

function useVersions(id: string | null, version: number | undefined) {
  const [list, setList] = useState<PromptVersion[]>([]);
  const reload = useCallback(() => {
    if (!id) return setList([]);
    fetchPromptVersions(id).then(setList).catch(() => setList([]));
  }, [id]);
  useEffect(reload, [reload, version]);
  return { list, reload };
}

// ── Список и редактор ────────────────────────────────────────────────────────

function PromptsTab() {
  const { data } = useLive("prompts", fetchPrompts);
  const designer = useDesigner();
  const [sel, setSel] = useState<string>("core");
  if (!data) return <p className="placeholder">Загрузка…</p>;

  const groups = ASSET_CATEGORIES.map((c) => ({ c, items: data.items.filter((p) => p.purpose === c.id) })).filter((g) => g.items.length);
  const thumb = (img?: string | null) => (img ? <img className="prompt-item-img" src={assetUrl(img)} alt="" /> : <span className="prompt-item-img empty" />);
  return (
    <div className="prompts-layout">
      <nav className="prompt-list" aria-label="Промпты">
        <button className={`prompt-item ${sel === "core" ? "on" : ""}`} onClick={() => setSel("core")}>
          {thumb(data.core.image)}
          <span><strong>Стилевое ядро</strong><span className="muted">Общее для всех · {versionLabel(data.core.version, data.core.versionName, data.core.rating)}</span></span>
        </button>
        {groups.map((g) => (
          <div key={g.c.id}>
            <h4>{g.c.label}</h4>
            {g.items.map((p) => (
              <button key={p.id} className={`prompt-item ${sel === p.id ? "on" : ""}`} onClick={() => setSel(p.id)}>
                {thumb(p.image)}
                <span><strong>{p.title}</strong><span className="muted">{versionLabel(p.version, p.versionName, p.rating)}</span></span>
              </button>
            ))}
          </div>
        ))}
        {designer && <button className="btn small" onClick={() => setSel(NEW)}>+ Новый промпт</button>}
      </nav>
      <section className="prompt-editor">
        {sel === "core" ? (
          <CoreEditor key={`core${data.core.version}`} core={data.core} designer={designer} />
        ) : sel === NEW ? (
          <PromptEditor key="new" core={data.core} prompt={null} designer={designer} onSaved={setSel} onGone={() => setSel("core")} />
        ) : (
          <PromptEditor key={sel + (data.items.find((p) => p.id === sel)?.version ?? "")} core={data.core} prompt={data.items.find((p) => p.id === sel) ?? null} designer={designer} onSaved={setSel} onGone={() => setSel("core")} />
        )}
      </section>
    </div>
  );
}

function ReadOnlyNote() {
  return <p className="notice">Только просмотр. Чтобы править промпт и сохранять версии, включите «Режим дизайнера» внизу меню слева.</p>;
}

function SaveBar({ dirty, newVersion, nextVersion, disabled, onSave, onCancel }: { dirty: boolean; newVersion: boolean; nextVersion: number | null; disabled?: boolean; onSave: () => void; onCancel: () => void }) {
  if (!dirty) return null;
  return (
    <div className="save-bar">
      <span>
        <b>Есть несохранённые изменения.</b>{" "}
        <span className="muted">{newVersion ? "Текст изменился: сохранится как новая версия, прошлая останется в списке версий ниже." : "Текст не менялся, версия останется прежней."}</span>
      </span>
      <div className="row">
        <button className="btn ghost" onClick={onCancel}>Отменить</button>
        <button className="btn primary" disabled={disabled} onClick={onSave}>
          {nextVersion === null ? "Создать промпт" : newVersion ? `Сохранить как версию ${nextVersion}` : "Сохранить"}
        </button>
      </div>
    </div>
  );
}

function CoreEditor({ core, designer }: { core: PromptCore; designer: boolean }) {
  const brand = useBrand();
  const toast = useToast();
  const vars = useMemo(() => brandVars(brand.tokens), [brand.tokens]);
  const base = useMemo(() => ({ text: toPlain(core.text, vars), negative: toPlain(core.negative, vars) }), [core, vars]);
  const [d, setD] = useState(base);
  const dirty = d.text !== base.text || d.negative !== base.negative;
  const { list, reload } = useVersions("core", core.version);
  const ro = !designer;

  async function save() {
    try {
      const saved = await saveCoreApi({ text: toStored(d.text, core.text, vars), negative: toStored(d.negative, core.negative, vars) });
      toast(`Сохранено: версия ${saved.version}`);
    } catch (e) { toast((e as Error).message, "error"); }
  }

  return (
    <div className="stack-form">
      <div className="editor-title">
        <h2>Стилевое ядро</h2>
        <span className="badge">версия {core.version}{core.versionName ? ` · ${core.versionName}` : ""}</span>
      </div>
      <p className="muted">Общая часть, которая добавляется к каждому промпту: как выглядит бренд и чего нельзя рисовать.</p>
      {ro && <ReadOnlyNote />}
      <label className="field"><span>Описание стиля</span><textarea rows={9} value={d.text} readOnly={ro} onChange={(e) => setD({ ...d, text: e.target.value })} /></label>
      <label className="field"><span>Что нельзя рисовать</span><textarea rows={3} value={d.negative} readOnly={ro} onChange={(e) => setD({ ...d, negative: e.target.value })} /></label>
      {designer && <SaveBar dirty={dirty} newVersion nextVersion={core.version + 1} disabled={!d.text.trim()} onSave={save} onCancel={() => setD(base)} />}
      <Versions
        id="core"
        versions={list}
        current={core.version}
        category={null}
        designer={designer}
        onChanged={reload}
        onRestore={(v) => { setD({ text: toPlain(v.text, vars), negative: toPlain(v.negative ?? core.negative, vars) }); toast(`Текст версии ${v.version} подставлен. Сохраните, чтобы он стал новой версией.`); }}
      />
    </div>
  );
}

function PromptEditor({ core, prompt, designer, onSaved, onGone }: { core: PromptCore; prompt: PromptDef | null; designer: boolean; onSaved: (id: string) => void; onGone: () => void }) {
  const brand = useBrand();
  const toast = useToast();
  const ask = useConfirm();
  const vars = useMemo(() => brandVars(brand.tokens), [brand.tokens]);
  const original: PromptDef = prompt ?? { id: "", title: "", purpose: "backgrounds", models: ["openai", "gemini"], transparent: false, text: "", defaultSubject: "", notes: "", rating: null, version: 1 };
  const base = useMemo(() => ({ ...original, text: toPlain(original.text, vars) }), [prompt, vars]);
  const [d, setD] = useState<PromptDef>(base);
  const [subject, setSubject] = useState("");
  const [gen, setGen] = useState(false);
  const { list, reload } = useVersions(prompt?.id ?? null, prompt?.version);
  const ro = !designer;

  // Сравниваем только то, что правят руками: картинка версии и дата сохранения сюда не входят
  const contentKeys = ["title", "purpose", "text", "defaultSubject", "transparent"] as const;
  const editKeys = [...contentKeys, "notes"] as const;
  const differs = (keys: readonly (keyof PromptDef)[]) => keys.some((k) => JSON.stringify(d[k] ?? "") !== JSON.stringify(base[k] ?? ""));
  const newVersion = !prompt || differs(contentKeys);
  const dirty = differs(editKeys);
  const stored = useMemo<PromptDef>(() => {
    const out = { ...base, text: toStored(d.text, original.text, vars) } as PromptDef;
    for (const k of editKeys) if (k !== "text") (out as unknown as Record<string, unknown>)[k] = d[k];
    delete out.image;
    return out;
  }, [d, base]);
  // Подсказку формата не добавляем: формат выставляется при генерации
  const built = useMemo(() => buildPrompt({ brand: brand.tokens, core: { ...core, formatHints: {} }, prompt: stored, subject, layoutClass: "square" }), [brand.tokens, core, stored, subject]);
  const set = <K extends keyof PromptDef>(k: K, v: PromptDef[K]) => setD((x) => ({ ...x, [k]: v }));

  async function save() {
    const id = prompt?.id ?? slug(d.title);
    try {
      const saved = await savePromptApi(id, stored);
      toast(!prompt ? "Промпт создан" : newVersion ? `Сохранено: версия ${saved.version}` : "Сохранено");
      onSaved(saved.id);
    } catch (e) { toast((e as Error).message, "error"); }
  }
  async function remove() {
    if (!prompt || !(await ask(`Удалить промпт «${prompt.title}» вместе с версиями?`))) return;
    try { await deletePromptApi(prompt.id); toast("Удалено"); onGone(); } catch (e) { toast((e as Error).message, "error"); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(built.text); toast("Скопировано. Вставьте в Nano Banana или любой другой генератор."); }
    catch { toast("Браузер не дал доступ к буферу. Выделите текст и скопируйте вручную.", "error"); }
  }

  return (
    <div className="stack-form">
      <div className="editor-title">
        <h2>{prompt ? prompt.title : "Новый промпт"}</h2>
        {prompt && <span className="badge">версия {prompt.version}{prompt.versionName ? ` · ${prompt.versionName}` : ""}</span>}
        {prompt && designer && <button className="btn ghost danger small" onClick={remove}>Удалить</button>}
      </div>
      {ro && <ReadOnlyNote />}

      <div className="row wrap">
        <label className="field grow"><span>Название</span><input value={d.title} readOnly={ro} onChange={(e) => set("title", e.target.value)} /></label>
        <label className="field"><span>Категория</span>
          <select value={d.purpose} disabled={ro} onChange={(e) => set("purpose", e.target.value)}>
            {ASSET_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="switch prompt-switch"><input type="checkbox" checked={!!d.transparent} disabled={ro} onChange={(e) => set("transparent", e.target.checked)} /><span>Прозрачный фон</span></label>
      </div>
      <label className="field"><span>Промпт</span>
        <textarea rows={6} value={d.text} readOnly={ro} onChange={(e) => set("text", e.target.value)} placeholder="Что это за картинка и как она должна выглядеть. Стиль бренда добавится сам из стилевого ядра." />
      </label>
      <label className="field"><span>Что рисовать, если не указано другое</span><input value={d.defaultSubject ?? ""} readOnly={ro} onChange={(e) => set("defaultSubject", e.target.value)} /></label>
      <div className="row wrap">
        <label className="field grow"><span>Заметки: что работает, что нет</span><input value={d.notes ?? ""} readOnly={ro} onChange={(e) => set("notes", e.target.value)} /></label>
      </div>
      {designer && <SaveBar dirty={dirty} newVersion={newVersion} nextVersion={prompt ? prompt.version + 1 : null} disabled={!d.title.trim() || !d.text.trim()} onSave={save} onCancel={() => setD(base)} />}

      <div className="prompt-ready">
        <h3>Готовый запрос</h3>
        <label className="field"><span>Что нарисовать</span><input value={subject} placeholder={d.defaultSubject || "Опишите объект"} onChange={(e) => setSubject(e.target.value)} /></label>
        <pre className="prompt-preview">{built.text}</pre>
        <div className="row wrap">
          <button className="btn primary" onClick={copy}>Скопировать</button>
          {prompt && !STATIC && <button className="btn" onClick={() => setGen(true)}>Сгенерировать здесь</button>}
        </div>
      </div>

      {prompt && (
        <Versions
          id={prompt.id}
          versions={list}
          current={prompt.version}
          category={prompt.purpose}
          designer={designer}
          onChanged={reload}
          onRestore={(v) => { setD({ ...d, text: toPlain(v.text, vars), title: v.title ?? d.title }); toast(`Текст версии ${v.version} подставлен. Сохраните, чтобы он стал новой версией.`); }}
        />
      )}
      {gen && prompt && <GenerateModal category={prompt.purpose} promptId={prompt.id} subject={subject} onClose={() => setGen(false)} />}
    </div>
  );
}

function slug(s: string) {
  const tr: Record<string, string> = { а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"e",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",м:"m",н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"h",ц:"c",ч:"ch",ш:"sh",щ:"sch",ы:"y",э:"e",ю:"yu",я:"ya" };
  return s.toLowerCase().split("").map((ch) => tr[ch] ?? ch).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "prompt";
}

// ── Версии с картинками ──────────────────────────────────────────────────────

function Versions({ id, versions, current, category, designer, onChanged, onRestore }: {
  id: string;
  versions: PromptVersion[];
  current: number;
  category: string | null;
  designer: boolean;
  onChanged: () => void;
  onRestore: (v: PromptVersion) => void;
}) {
  const toast = useToast();
  const brand = useBrand();
  const vars = useMemo(() => brandVars(brand.tokens), [brand.tokens]);
  const [picking, setPicking] = useState<PromptVersion | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  async function setMeta(v: PromptVersion, patch: { name?: string | null; rating?: number | null }) {
    try {
      await setPromptVersionMeta(id, v.version, patch);
      onChanged();
    } catch (e) { toast((e as Error).message, "error"); }
  }

  async function attach(v: PromptVersion, image: string | null) {
    setPicking(null);
    try {
      await setPromptVersionImage(id, v.version, image);
      toast(image ? `Картинка прикреплена к версии ${v.version}` : `Картинка версии ${v.version} убрана`);
      onChanged();
    } catch (e) { toast((e as Error).message, "error"); }
  }

  return (
    <div className="versions-block">
      <h3>Версии</h3>
      <p className="muted">
        Новая версия появляется, когда вы сохраняете изменённый текст. К каждой версии можно прикрепить лучшую итоговую картинку: файл с компьютера или картинку из библиотеки.
      </p>
      <div className="versions-grid">
        {versions.map((v) => (
          <article key={v.version} className={`version-card ${v.version === current ? "current" : ""}`}>
            {(designer || !!v.rating) && (
              <div className="version-rating" title="Оценка версии">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" disabled={!designer} className={`star ${(v.rating ?? 0) >= n ? "on" : ""}`} aria-label={`Оценка ${n} из 5`} onClick={() => void setMeta(v, { rating: v.rating === n ? null : n })}>★</button>
                ))}
              </div>
            )}
            {v.image ? (
              <button className="version-img" onClick={() => setZoom(v.image!)} title="Открыть крупно"><img src={assetUrl(v.image)} alt={`Версия ${v.version}`} /></button>
            ) : designer ? (
              <button className="version-img empty" onClick={() => setPicking(v)}><span>+ Прикрепить картинку</span></button>
            ) : (
              <div className="version-img empty"><span>Без картинки</span></div>
            )}
            <div className="version-meta">
              <VersionName version={v.version} name={v.name ?? null} editable={designer} onSave={(name) => void setMeta(v, { name })} />
              {v.version === current && <span className="badge ok">текущая</span>}
              <span className="muted">{fmtDate(v.updatedAt)}</span>
            </div>
            <p className={`version-text ${open === v.version ? "open" : ""}`} onClick={() => setOpen(open === v.version ? null : v.version)} title="Показать или скрыть весь текст">
              {toPlain(v.text, vars)}
            </p>
            {designer && (
              <div className="row wrap version-actions">
                {v.image && <button className="btn small ghost" onClick={() => setPicking(v)}>Заменить картинку</button>}
                {v.version !== current && <button className="btn small ghost" onClick={() => onRestore(v)}>Вернуть этот текст</button>}
              </div>
            )}
          </article>
        ))}
      </div>
      {picking && (
        <AssetPicker
          title={`Лучшая картинка версии ${picking.version}`}
          category={category}
          formatIds={[]}
          value={picking.image ?? null}
          onPick={(assetId) => void attach(picking, assetId)}
          onClose={() => setPicking(null)}
        />
      )}
      {zoom && (
        <div className="modal-backdrop lightbox" onMouseDown={() => setZoom(null)}>
          <img src={assetUrl(zoom, "image.webp")} alt="" />
        </div>
      )}
    </div>
  );
}

function VersionName({ version, name, editable, onSave }: { version: number; name: string | null; editable: boolean; onSave: (name: string | null) => void }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(name ?? "");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setVal(name ?? ""), [name]);
  useEffect(() => { if (edit) ref.current?.select(); }, [edit]);
  const commit = () => {
    setEdit(false);
    const next = val.trim() || null;
    if (next !== name) onSave(next);
  };
  if (edit) {
    return (
      <input
        ref={ref}
        className="version-name-input"
        value={val}
        maxLength={60}
        placeholder={`Версия ${version}`}
        onChange={(e) => setVal(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") { setVal(name ?? ""); setEdit(false); } }}
      />
    );
  }
  const label = name ? <><strong>{name}</strong><span className="muted version-num">версия {version}</span></> : <strong>Версия {version}</strong>;
  return editable ? (
    <button type="button" className="version-name" title="Назвать версию" onClick={() => setEdit(true)}>{label}{!name && <span className="muted version-hint">назвать</span>}</button>
  ) : (
    <span className="version-name static">{label}</span>
  );
}

// ── Журнал (только полная версия) ────────────────────────────────────────────

function JournalTab() {
  const { data } = useLive("generations", fetchGenerations);
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <p className="placeholder">Загрузка…</p>;
  if (!data.length) return <p className="placeholder">Генераций пока не было.</p>;
  return (
    <table className="table journal">
      <thead><tr><th>Когда</th><th>Модель</th><th>Промпт</th><th>Форматы</th><th>Статус</th><th>Цена</th><th>Результат</th></tr></thead>
      <tbody>
        {data.map((g) => (
          <tr key={g.id}>
            <td>{new Date(g.createdAt).toLocaleString("ru-RU")}<br /><span className="muted">{g.author}</span></td>
            <td>{PROVIDER_LABEL[g.provider] ?? g.provider}<br /><span className="muted">{g.model}, {g.mode === "final" ? "финал" : "черновик"}</span></td>
            <td>{g.promptId} <span className="muted">v{g.promptVersion}</span><br /><span className="muted">{g.subject || "без описания"}</span></td>
            <td>{g.formatIds.join(", ")}</td>
            <td>
              <span className={`status-badge static ${g.status === "ok" ? "approved" : g.status === "error" ? "bad" : "inbox"}`}>{g.status === "ok" ? "Готово" : g.status === "error" ? "Ошибка" : "Идёт"}</span>
              {g.error && <p className="form-error">{g.error}</p>}
            </td>
            <td>{g.costUsd ? `${g.costUsd.toFixed(2)} $` : "0"}</td>
            <td>
              <div className="mini-thumbs">{g.assetIds.map((id) => <img key={id} src={assetUrl(id)} alt="" />)}</div>
              <button className="btn small ghost" onClick={() => setOpen(open === g.id ? null : g.id)}>{open === g.id ? "Скрыть промпт" : "Показать промпт"}</button>
              {open === g.id && <pre className="prompt-preview">{g.prompt}</pre>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ── Лимиты и ключи (только полная версия) ────────────────────────────────────

function LimitsTab() {
  const { data } = useLive("generations", fetchProviders);
  const designer = useDesigner();
  const toast = useToast();
  const [s, setS] = useState<GenSettings | null>(null);
  useEffect(() => { if (data) setS(data.settings); }, [data?.settings]);
  if (!data || !s) return <p className="placeholder">Загрузка…</p>;
  const u = data.usage;
  const dirty = JSON.stringify(s) !== JSON.stringify(data.settings);
  const price = (id: string, mode: "draft" | "final", v: number) => setS({ ...s, prices: { ...s.prices, [id]: { ...(s.prices[id] ?? { draft: 0, final: 0 }), [mode]: v } } });
  async function save() {
    try { await saveGenSettings(s!); toast("Настройки сохранены"); } catch (e) { toast((e as Error).message, "error"); }
  }
  const meter = (label: string, v: number, max: number, fmt: (n: number) => string) => (
    <div className="meter"><div className="row between"><span>{label}</span><b>{fmt(v)} из {fmt(max)}</b></div>
      <div className="bar"><i style={{ width: `${Math.min(100, max ? (v / max) * 100 : 0)}%` }} /></div></div>
  );
  return (
    <div className="stack-form">
      <div className="card">
        {meter("Картинок сегодня", u.today, u.dailyLimit, String)}
        {meter("Потрачено за месяц (оценка)", u.spentMonth, u.monthlyBudgetUsd, (n) => `${n.toFixed(2)} $`)}
        <p className="muted">Цены ориентировочные: реальные списания смотрите в кабинетах провайдеров. При достижении лимита сервер откажет в генерации.</p>
      </div>

      <h3>Провайдеры</h3>
      <table className="table">
        <thead><tr><th>Провайдер</th><th>Модель</th><th>Статус</th><th>Референсы</th><th>Прозрачность</th></tr></thead>
        <tbody>
          {data.providers.map((p) => (
            <tr key={p.id}>
              <td>{p.label}</td><td>{p.model}</td>
              <td>{p.available ? <span className="status-badge static approved">Готов</span> : <span className="muted">{p.reason}</span>}</td>
              <td>{p.supportsRefs ? "да" : "нет"}</td><td>{p.supportsTransparent ? "родная" : "через удаление фона"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">Ключи лежат только на сервере, в файле <code>.env</code> (OPENAI_API_KEY, GEMINI_API_KEY), и в браузер не попадают. Шаблон: <code>.env.example</code>. После правки перезапустите сервер.</p>

      <h3>Настройки</h3>
      <div className="row wrap">
        <label className="field"><span>Провайдер по умолчанию</span>
          <select value={s.defaultProvider} disabled={!designer} onChange={(e) => setS({ ...s, defaultProvider: e.target.value })}>
            {data.providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Качество по умолчанию</span>
          <select value={s.defaultMode} disabled={!designer} onChange={(e) => setS({ ...s, defaultMode: e.target.value as GenSettings["defaultMode"] })}>
            <option value="draft">Черновик</option><option value="final">Финал</option>
          </select>
        </label>
        <label className="field"><span>Лимит картинок в день</span><input type="number" min={0} value={s.dailyLimit} readOnly={!designer} onChange={(e) => setS({ ...s, dailyLimit: Number(e.target.value) })} /></label>
        <label className="field"><span>Бюджет на месяц, $</span><input type="number" min={0} step={1} value={s.monthlyBudgetUsd} readOnly={!designer} onChange={(e) => setS({ ...s, monthlyBudgetUsd: Number(e.target.value) })} /></label>
      </div>
      <div className="field"><span>Цена одной картинки, $ (для оценки)</span>
        <table className="table">
          <thead><tr><th>Провайдер</th><th>Черновик</th><th>Финал</th></tr></thead>
          <tbody>
            {data.providers.map((p) => (
              <tr key={p.id}><td>{p.label}</td>
                {(["draft", "final"] as const).map((m) => (
                  <td key={m}><input type="number" step={0.005} min={0} value={s.prices[p.id]?.[m] ?? 0} readOnly={!designer} onChange={(e) => price(p.id, m, Number(e.target.value))} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {designer ? <div className="row"><button className="btn primary" disabled={!dirty} onClick={save}>Сохранить</button></div>
        : <p className="muted">Менять лимиты может дизайнер.</p>}
    </div>
  );
}
