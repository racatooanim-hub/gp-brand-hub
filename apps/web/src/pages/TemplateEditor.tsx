import { useCallback, useEffect, useMemo, useState } from "react";
import { defaultPostData, layoutClassOf, layoutKeyFor, longPostData, validateTemplate, type Box, type FormatItem, type Issue, type Lang, type Template } from "@gp/core";
import { duplicateTemplate, fetchTemplate, saveTemplate } from "../api";
import { useBrand, useDesigner } from "../context";
import { useLive } from "../live";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { Seg } from "../components/ui";
import { useHistory } from "../studio/history";
import { logoUrls, useFontsReady, useImageMap } from "../studio/browser";
import { PostCanvas } from "../studio/PostCanvas";
import { ExamplesRail } from "../studio/ExamplesRail";
import { LayoutStage } from "../templates/LayoutStage";
import { FieldsPanel, JsonPanel, LayoutPanel, MainPanel, type Mut } from "../templates/panels";

type Tab = "main" | "fields" | "layout" | "json";
type Sample = "short" | "long";

/** Фокус в текстовом поле, где стрелки и Ctrl+Z нужны самому полю. Чекбоксы, селекты и кнопки не считаются */
const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || t.tagName === "TEXTAREA" || (t instanceof HTMLInputElement && !["checkbox", "radio", "button", "range", "color", "file"].includes(t.type)));

export function TemplateEditor({ id }: { id: string }) {
  const brand = useBrand();
  const designer = useDesigner();
  const toast = useToast();
  const ask = useConfirm();
  const ready = useFontsReady(brand.tokens);
  const logos = useImageMap(useMemo(() => logoUrls(brand), [brand]));
  const loader = useCallback(() => fetchTemplate(id), [id]);
  const { data: remote, error } = useLive("templates", loader);
  const hist = useHistory<Template>();
  const [saved, setSaved] = useState<Template | null>(null);
  const [remoteChanged, setRemoteChanged] = useState(false);
  const [tab, setTab] = useState<Tab>("layout");
  const [sample, setSample] = useState<Sample>("short");
  const [lang, setLang] = useState<Lang>("ru");
  const [layoutKey, setLayoutKey] = useState<string>("square");
  const [comp, setComp] = useState<string | null>(null);
  const [stageFmt, setStageFmt] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [tileIssues, setTileIssues] = useState<Record<string, Issue[]>>({});
  const [saving, setSaving] = useState(false);

  const draft = hist.value;
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const allFormats = brand.formats.items.filter((f) => f.width && f.height);
  // Выбранная композиция: первая из списка, если шаблон с композициями; null = основные layouts
  const compId = draft?.compositions?.length ? (draft.compositions.find((c) => c.id === comp)?.id ?? draft.compositions[0].id) : null;
  // Раскладки, которые сейчас правим: выбранной композиции или основные
  const layoutMapOf = useCallback(
    (t: Template): Template["layouts"] => (compId ? t.compositions?.find((c) => c.id === compId)?.layouts : null) ?? t.layouts,
    [compId],
  );
  const layoutsMap = draft ? layoutMapOf(draft) : null;

  // Пришла версия с сервера: берём её, если своих несохранённых правок нет
  useEffect(() => {
    if (!remote) return;
    if (!saved || !dirty) {
      hist.reset(remote);
      setSaved(remote);
      setRemoteChanged(false);
      if (!saved) {
        const first = allFormats.find((f) => remote.formats.includes(f.id));
        const map = remote.compositions?.[0]?.layouts ?? remote.layouts;
        setLayoutKey((first && layoutKeyFor({ ...remote, layouts: map }, first)) ?? Object.keys(map)[0] ?? "square");
      }
    } else if (JSON.stringify(remote) !== JSON.stringify(saved)) setRemoteChanged(true);
  }, [remote]);

  // Несохранённые правки: предупреждаем при закрытии вкладки
  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", on);
    return () => window.removeEventListener("beforeunload", on);
  }, [dirty]);

  const mut: Mut = useCallback(
    (fn, opts) => {
      if (!designer) return;
      hist.set((t) => {
        const n = structuredClone(t);
        fn(n);
        return n;
      }, opts);
    },
    [designer, hist.set],
  );

  // Горячие клавиши: отмена, сохранение, стрелки двигают выбранный слой
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === "KeyS") {
        e.preventDefault();
        void save();
        return;
      }
      if (mod && e.code === "KeyZ") {
        if (isTyping(e.target)) return;
        e.preventDefault();
        if (e.shiftKey) hist.redo();
        else hist.undo();
        return;
      }
      if (mod && e.code === "KeyY") {
        if (isTyping(e.target)) return;
        e.preventDefault();
        hist.redo();
        return;
      }
      if (isTyping(e.target)) return;
      if (tab === "layout" && selected != null && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.02 : 0.005;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        mut((n) => {
          const el = layoutMapOf(n)[layoutKey]?.elements[selected];
          if (!el) return;
          el.box = { ...el.box, x: Math.round((el.box.x + dx) * 1000) / 1000, y: Math.round((el.box.y + dy) * 1000) / 1000 };
        });
      }
      if (tab === "layout" && selected != null && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        mut((n) => void layoutMapOf(n)[layoutKey]?.elements.splice(selected, 1), { separate: true });
        setSelected(null);
      }
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  const formats = useMemo(() => (draft ? allFormats.filter((f) => draft.formats.includes(f.id)) : []), [draft?.formats, allFormats]);
  const problems = useMemo(() => (draft ? validateTemplate(draft, brand.formats.items) : []), [draft, brand.formats]);
  const data = useMemo(() => {
    if (!draft) return null;
    const base = sample === "long" ? longPostData(draft) : defaultPostData(draft);
    return compId ? { ...base, composition: compId } : base;
  }, [draft, sample, compId]);
  // На сцене раскладка без зеркала, чтобы рамки совпадали с тем, что правится
  const stageData = useMemo(() => (data ? { ...data, mirror: false } : null), [data]);

  // Формат для сцены: выбранный, иначе первый формат шаблона с этой раскладкой, иначе любой подходящего класса
  const stageFormat: FormatItem | null = useMemo(() => {
    if (!draft || !layoutsMap) return null;
    const pick = allFormats.find((f) => f.id === stageFmt && (layoutKey === f.id || (!layoutsMap[f.id] && layoutClassOf(f) === layoutKey)));
    return (
      pick ??
      formats.find((f) => (layoutsMap[f.id] ? f.id === layoutKey : layoutClassOf(f) === layoutKey)) ??
      allFormats.find((f) => f.id === layoutKey || layoutClassOf(f) === layoutKey) ??
      null
    );
  }, [draft, layoutsMap, stageFmt, layoutKey, formats]);

  const onTileIssues = useCallback((key: string, issues: Issue[]) => {
    setTileIssues((m) => (JSON.stringify(m[key]) === JSON.stringify(issues) ? m : { ...m, [key]: issues }));
  }, []);

  const summary = useMemo(() => {
    const map = new Map<string, { issue: Issue; where: string[] }>();
    for (const f of formats) {
      for (const i of tileIssues[`${f.id}:${lang}:${sample}`] ?? []) {
        if (i.code === "assetMissing" || i.code === "required") continue;
        const k = `${i.severity}|${i.message}`;
        const e = map.get(k) ?? { issue: i, where: [] };
        if (!e.where.includes(f.title)) e.where.push(f.title);
        map.set(k, e);
      }
    }
    return [...map.values()].sort((a, b) => (a.issue.severity === b.issue.severity ? 0 : a.issue.severity === "error" ? -1 : 1));
  }, [tileIssues, formats, lang, sample]);

  async function save() {
    if (!draft || !designer || !dirty) return;
    if (problems.length) {
      toast(`Не сохранено: ${problems[0]}`, "error");
      return;
    }
    setSaving(true);
    try {
      const res = await saveTemplate(draft);
      setSaved(res);
      setRemoteChanged(false);
      toast("Шаблон сохранён, студия уже видит изменения", "ok");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function back() {
    if (dirty && !(await ask("Есть несохранённые правки. Уйти без сохранения?", { ok: "Уйти" }))) return;
    location.hash = "#/templates";
  }

  async function copy() {
    if (dirty && !(await ask("Копия делается из сохранённой версии. Несохранённые правки в неё не попадут. Продолжить?", { ok: "Сделать копию", danger: false }))) return;
    try {
      const c = await duplicateTemplate(id);
      toast(`Создана копия «${c.title}», она скрыта из студии`, "ok");
      location.hash = `#/templates/${c.id}`;
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  const onBox = useCallback((i: number, box: Box) => mut((n) => void (layoutMapOf(n)[layoutKey]!.elements[i].box = box), { separate: true }), [mut, layoutMapOf, layoutKey]);

  if (error && !remote) {
    return (
      <div className="page">
        <h2>Шаблон не открылся</h2>
        <p className="form-error">{error}</p>
        <a className="btn" href="#/templates">К списку</a>
      </div>
    );
  }
  if (!draft || !data || !stageData) return <div className="boot">Загрузка…</div>;

  const layout = layoutsMap?.[layoutKey];
  const stageFormats = allFormats.filter((f) => f.id === layoutKey || (!layoutsMap?.[f.id] && layoutClassOf(f) === layoutKey));
  const hasErrors = summary.some((s) => s.issue.severity === "error");

  return (
    <div className="editor">
      <div className="editor-bar">
        <button className="btn ghost" onClick={back}>← Шаблоны</button>
        <strong className="tpl-ed-title">{draft.title}</strong>
        <code className="badge">{draft.id}</code>
        {draft.enabled === false && <span className="badge warn">скрыт из студии</span>}
        {draft.archived && <span className="badge">в архиве</span>}
        <div className="spacer" />
        {remoteChanged && <span className="badge warn" title="Кто-то изменил файл, пока вы правили. При сохранении ваша версия заменит его.">файл изменён на диске</span>}
        <span className={`save-state ${dirty ? "saving" : "saved"}`}>{dirty ? "Есть несохранённые правки" : "Сохранено"}</span>
        {designer && (
          <>
            <button className="btn ghost" onClick={hist.undo} disabled={!hist.canUndo} title="Отменить (Ctrl+Z)">↶</button>
            <button className="btn ghost" onClick={hist.redo} disabled={!hist.canRedo} title="Вернуть (Ctrl+Y или Ctrl+Shift+Z)">↷</button>
            <button className="btn ghost" onClick={() => saved && hist.set(() => structuredClone(saved), { separate: true })} disabled={!dirty}>Сбросить правки</button>
            <button className="btn ghost" onClick={copy}>Копия</button>
            <button className="btn primary" onClick={save} disabled={!dirty || saving || problems.length > 0} title="Ctrl+S">{saving ? "Сохраняю…" : "Сохранить"}</button>
          </>
        )}
      </div>

      <div className="editor-body tpl-ed with-rail">
        <aside className="editor-form">
          {!designer && <p className="notice">Только просмотр. Чтобы менять шаблон, включите «Режим дизайнера» внизу меню.</p>}
          <Seg value={tab} options={[["main", "Основное"], ["fields", "Поля"], ["layout", "Раскладка"], ["json", "JSON"]]} onChange={setTab} />
          <fieldset className="tpl-fs" disabled={!designer}>
            {tab === "main" && <MainPanel t={draft} mut={mut} formats={allFormats} />}
            {tab === "fields" && <FieldsPanel t={draft} mut={mut} ask={(text) => ask(text)} />}
            {tab === "layout" && stageFormat && (
              <LayoutPanel t={draft} mut={mut} layoutKey={layoutKey} setLayoutKey={(k) => { setLayoutKey(k); setStageFmt(null); }} selected={selected} setSelected={setSelected} format={stageFormat} formats={allFormats} toast={toast} ask={(text) => ask(text)} compId={compId} setCompId={(id) => { setComp(id); setSelected(null); const map = draft.compositions?.find((c) => c.id === id)?.layouts; const f = allFormats.find((x) => x.id === stageFormat.id); if (map) setLayoutKey((f && layoutKeyFor({ ...draft, layouts: map }, f)) ?? Object.keys(map)[0] ?? "square"); }} />
            )}
            {tab === "json" && (
              <JsonPanel
                key={JSON.stringify(draft).length}
                t={draft}
                apply={(next) => {
                  if (next.id !== draft.id) return "id менять нельзя: сделайте копию шаблона";
                  hist.set(() => next, { separate: true });
                  return null;
                }}
              />
            )}
          </fieldset>
        </aside>

        <section className="editor-preview">
          <div className="preview-bar">
            <div className="chips seg">
              {([["short", "Обычный текст"], ["long", "Самый длинный"]] as [Sample, string][]).map(([k, label]) => (
                <button key={k} className={`chip ${sample === k ? "on" : ""}`} onClick={() => setSample(k)} title={k === "long" ? "Все поля заполнены до лимита символов" : "Примеры из полей шаблона"}>{label}</button>
              ))}
            </div>
            <div className="chips seg">
              {(["ru", "en"] as Lang[]).map((l) => <button key={l} className={`chip ${lang === l ? "on" : ""}`} onClick={() => setLang(l)}>{l.toUpperCase()}</button>)}
            </div>
          </div>

          {problems.length > 0 && (
            <div className="summary bad">
              <details open>
                <summary>Нельзя сохранить: {problems.length}</summary>
                <ul className="issues">{problems.map((p, i) => <li key={i} className="error"><span className="badge bad">Ошибка</span><div>{p}</div></li>)}</ul>
              </details>
            </div>
          )}
          <div className={`summary ${hasErrors ? "bad" : summary.length ? "warn" : "ok"}`}>
            {summary.length === 0 ? (
              <span>Во всех форматах всё помещается ({sample === "long" ? "самый длинный текст" : "обычный текст"}, {lang.toUpperCase()}).</span>
            ) : (
              <details open={hasErrors}>
                <summary>Замечаний в превью: {summary.length}</summary>
                <ul className="issues">
                  {summary.map((g, i) => (
                    <li key={i} className={g.issue.severity}>
                      <span className={`badge ${g.issue.severity === "error" ? "bad" : "warn"}`}>{g.issue.severity === "error" ? "Ошибка" : "Замечание"}</span>
                      <div>{g.issue.message}<small className="muted"> {g.where.join(", ")}</small></div>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          {tab === "layout" && layout && stageFormat && (
            <div className="stage-wrap">
              <div className="row wrap stage-bar">
                <span className="muted small">Сцена:</span>
                <div className="chips">
                  {stageFormats.map((f) => (
                    <button key={f.id} className={`chip ${stageFormat.id === f.id ? "on" : ""}`} onClick={() => setStageFmt(f.id)}>{f.title}<small>{f.width}×{f.height}</small></button>
                  ))}
                </div>
                <span className="muted small">Пунктир: безопасная зона. Тяните рамку мышью, угол меняет размер, стрелки сдвигают (Shift крупнее).</span>
              </div>
              <LayoutStage
                template={draft}
                layout={layout}
                format={stageFormat}
                data={stageData}
                logos={logos}
                ready={ready}
                maxWidth={720}
                maxHeight={620}
                selected={selected}
                onSelect={setSelected}
                onBox={onBox}
                editable={designer}
              />
            </div>
          )}

          <h4 className="tiles-head">Все форматы шаблона</h4>
          <div className="tiles">
            {formats.map((f) => {
              const key = `${f.id}:${lang}:${sample}`;
              const n = tileIssues[key]?.filter((i) => i.code !== "assetMissing" && i.code !== "required").length ?? 0;
              const bad = tileIssues[key]?.some((i) => i.severity === "error" && i.code !== "required");
              return (
                <figure key={f.id} className={`tile ${bad ? "bad" : n ? "warn" : ""}`} style={{ flexBasis: f.width! > f.height! ? "100%" : undefined }}>
                  <button className="tile-canvas" onClick={() => { const k = layoutsMap && layoutKeyFor({ ...draft, layouts: layoutsMap }, f); if (k) { setLayoutKey(k); setStageFmt(f.id); setTab("layout"); setSelected(null); } }} title="Открыть раскладку этого формата">
                    <PostCanvas
                      ready={ready}
                      label={`${f.title} ${lang.toUpperCase()}`}
                      args={{ brand: brand.tokens, template: draft, format: f, lang, data, images: {}, logos, assets: {}, scale: Math.min(0.42, 480 / f.width!), placeholders: true }}
                      onIssues={(i) => onTileIssues(key, i)}
                    />
                  </button>
                  <figcaption>
                    <strong>{f.title}</strong> <small className="muted">{f.width}×{f.height} · {(layoutsMap && layoutKeyFor({ ...draft, layouts: layoutsMap }, f)) ?? "нет раскладки"}</small>
                    {n > 0 && <span className={`badge ${bad ? "bad" : "warn"}`}>{n}</span>}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </section>

        <ExamplesRail template={draft} format={tab === "layout" ? stageFormat : null} limit={30} storageKey="template" title="Удачные посты этого шаблона" />
      </div>
    </div>
  );
}
