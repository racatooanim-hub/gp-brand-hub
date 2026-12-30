import { ReleaseNotice } from "../cloud/ReleaseNotice";
import { draftWriter, flushOnLeave, type SaveState } from "../studio/draftWriter";
import { Icon } from "../components/Icon";
import { TaskBrief } from "../studio/TaskBrief";
import { FeedPreview } from "../studio/FeedPreview";
import { useAssets } from "../context";
import { Like } from "../components/Likes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { partnerIds, decorGridFor, safeRect, carryOverData, checkPost, DEFAULT_MOTION, postTitle, type FormatItem, type Issue, type Lang, type PipelineTask, type PostData, type Template } from "@gp/core";
import { api, CLOUD, STATIC, createDraft, deleteDraft, fetchAllTemplates, fetchDraft, themedAssetUrl, backgroundUrl, saveDraft } from "../api";
import { useBrand } from "../context";
import { useLive } from "../live";
import { AuthorChip } from "../components/Avatar";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { useFontsReady, useImageMap, logoUrls } from "../studio/browser";
import { ExportDialog } from "../studio/ExportDialog";
import { FieldsForm } from "../studio/FieldsForm";
import { useHistory } from "../studio/history";
import { PostCanvas } from "../studio/PostCanvas";
import { MotionPlayer } from "../studio/MotionPlayer";
import { ExamplesRail } from "../studio/ExamplesRail";

type State = { templateId: string; data: PostData };
type ViewLang = "ru" | "en" | "both";
const NEXT_LANG: Record<ViewLang, ViewLang> = { ru: "en", en: "both", both: "ru" };

const ZOOM_MIN = 50;
const ZOOM_MAX = 250;
const ZOOM_STEP = 10;
const ZOOM_KEY = "gp.tileZoom";
/** Ширина плитки превью на 100%: обычные форматы и горизонтальные */
const TILE_W = 300;
const TILE_W_WIDE = 560;

function useTileZoom(): [number, (z: number) => void] {
  const [zoom, setZoom] = useState(() => {
    const n = Number(localStorage.getItem(ZOOM_KEY));
    return n >= ZOOM_MIN && n <= ZOOM_MAX ? n : 100;
  });
  const set = (z: number) => {
    const v = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(z / ZOOM_STEP) * ZOOM_STEP));
    setZoom(v);
    try { localStorage.setItem(ZOOM_KEY, String(v)); } catch { /* без сохранения */ }
  };
  return [zoom, set];
}

/** Фокус в текстовом поле: там Ctrl+Z отменяет ввод внутри поля. Слайдеры, чекбоксы, селекты и кнопки — не текст, отмена идёт в историю студии. */
function isTextField(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["checkbox", "radio", "range", "button", "submit", "color", "file"].includes((el as HTMLInputElement).type)));
}

export function StudioEditor({ draftId }: { draftId: string }) {
  const brand = useBrand();
  const toast = useToast();
  const ask = useConfirm();
  const hist = useHistory<State>();
  // Берём и скрытые шаблоны: черновик со скрытым или архивным шаблоном должен открываться
  const { data: allTemplates } = useLive("templates", fetchAllTemplates);
  const templates = useMemo(() => allTemplates?.filter((t) => (t.enabled !== false && !t.archived) || t.id === hist.value?.templateId) ?? null, [allTemplates, hist.value?.templateId]);
  const { data: assetList, error: assetError } = useAssets();
  const fontsReady = useFontsReady(brand.tokens);

  const taskId = !STATIC && draftId.startsWith("task_") ? draftId.slice(5) : "";
  const {data: task, error: taskError} = useLive(taskId ? "pipeline" : [], () => taskId ? api<PipelineTask>("/api/pipeline/"+taskId) : Promise.resolve(null));
  const [name, setName] = useState("");
  const [loadError, setLoadError] = useState("");
  const [author, setAuthor] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveState>("saved");
  const [fmtIds, setFmtIds] = useState<string[] | null>(null);
  const [viewLang, setViewLang] = useState<ViewLang>("ru");
  const [showExport, setShowExport] = useState(false);
  const [decorGrid, setDecorGrid] = useState(false);
  const [guides, setGuides] = useState(false);
  const [copying, setCopying] = useState<string | null>(null);
  const [feed, setFeed] = useState<{format: FormatItem; lang: Lang} | null>(null);
  const [big, setBig] = useState<{ format: FormatItem; lang: Lang } | null>(null);
  const [tileIssues, setTileIssues] = useState<Record<string, Issue[]>>({});
  const [zoom, setZoom] = useTileZoom();

  const value = hist.value;
  const template = templates?.find((t) => t.id === value?.templateId) ?? null;

  // ── Загрузка черновика ──
  const loaded = useRef(false);
  const writer = useMemo(() => draftWriter<State & {name: string}>(
    patch => saveDraft(draftId,patch), setStatus
  ), [draftId]);
  useEffect(() => {
    loaded.current = false;
    hist.reset(null);
    setLoadError("");
    let alive = true;
    fetchDraft(draftId)
      .then((d) => {
        if (!alive) return;
        setName(d.name);
        setAuthor(d.author || null);
        hist.reset({ templateId: d.templateId, data: d.data });
        writer.init({ name: d.name, templateId: d.templateId, data: d.data });
        loaded.current = true;
      })
      .catch((e: Error) => alive && setLoadError(e.message));
    return () => { alive = false; };
  }, [draftId, writer]);

  // ── Автосохранение ──
  useEffect(() => {
    if (loaded.current && value) writer.change({ name, templateId: value.templateId, data: value.data });
  }, [value, name, writer]);

  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (!writer.dirty()) return;
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("beforeunload", guard);
      if (loaded.current) flushOnLeave(draftId, writer);
    };
  }, [draftId, writer]);

  // ── Форматы шаблона ──
  const allFormats = useMemo(
    () => (template ? brand.formats.items.filter((f) => template.formats.includes(f.id) && f.width && f.height) : []),
    [brand.formats.items, template],
  );
  const activeFmtIds = useMemo(() => {
    const ids = (fmtIds ?? task?.formats ?? allFormats.map((f) => f.id)).filter((id) => allFormats.some((f) => f.id === id));
    return ids.length ? ids : allFormats.map((f) => f.id);
  }, [fmtIds, task?.formats, allFormats]);
  const shownFormats = allFormats.filter((f) => activeFmtIds.includes(f.id));
  const langs: Lang[] = template?.profileLogo ? ["ru"] : viewLang === "both" ? ["ru", "en"] : [viewLang];

  // ── Картинки и логотипы ──
  const imageUrls = useMemo(() => {
    const urls: Record<string, string> = {};
    const add = (id?: string | null) => {
      if (!id) return;
      if (assetList || assetError) urls[id] = themedAssetUrl(id, value?.data.bgColor);
    };

    if (value) partnerIds(value.data).forEach(add);
    for (const ex of value?.data.extras ?? []) add(ex.assetId);
    for (const v of Object.values(value?.data.fields ?? {})) {
      if (v && typeof v === "object" && "assetId" in v) add(v.assetId);
    }
    if (value?.data.backgroundAssetId && (assetList || assetError))
      urls[value.data.backgroundAssetId] = backgroundUrl(value.data);
    return urls;
  }, [value?.data, assetList, assetError]);
  const images = useImageMap(imageUrls);
  const bgId = value?.data.backgroundAssetId;
  const waitingForDecor = template?.profileLogo && Object.entries(imageUrls).some(([id, url]) =>
    images[id]?.getAttribute("src") !== url && assetList?.some(a => a.id === id));
  const waitingForTheme = waitingForDecor || !!(bgId && value?.data.autoBackground &&
    (!images[bgId] || images[bgId]?.getAttribute("src") !== imageUrls[bgId]));
  const logos = useImageMap(useMemo(() => logoUrls(brand), [brand]));
  const assets = useMemo(() => Object.fromEntries((assetList ?? []).map((a) => [a.id, { id: a.id, name: a.name, status: a.status, category: a.category }])), [assetList]);
  const assetNames = useMemo(() => Object.fromEntries((assetList ?? []).map((a) => [a.id, a.name])), [assetList]);
  const assetCats = useMemo(() => Object.fromEntries((assetList ?? []).map((a) => [a.id, a.category])), [assetList]);

  // ── Действия ──
  const updateData = useCallback(
    (fn: (d: PostData) => PostData, opts?: { separate?: boolean }) => hist.set((s) => ({ ...s, data: fn(s.data) }), opts),
    [hist.set],
  );

  const switchTemplate = (id: string) => {
    const to = templates?.find((t) => t.id === id);
    if (!to || !template || !value) return;
    hist.set({ templateId: id, data: carryOverData(value.data, template, to) }, { separate: true });
    setFmtIds(null);
    setTileIssues({});
  };

  const duplicate = async () => {
    if (!value) return;
    try {
      const d = await createDraft(value.templateId, { ...value.data, example: false }, `${name || postTitle(template!, value.data)} (копия)`);
      location.hash = `#/studio/${d.id}`;
      toast("Копия создана");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const remove = async () => {
    if (!(await ask("Удалить черновик? Готовые экспорты в истории останутся."))) return;
    try {
      loaded.current = false;
      writer.discard();
      await deleteDraft(draftId);
      location.hash = "#/studio";
    } catch (e) {
      loaded.current = true;
      if (value) writer.change({name, templateId:value.templateId, data:value.data});
      toast((e as Error).message, "error");
    }
  };

  // ── Горячие клавиши ──
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === "KeyE") {
        e.preventDefault();
        if (!waitingForTheme) setShowExport(true);
      } else if (mod && e.code === "KeyZ") {
        if (isTextField(e.target)) return;
        e.preventDefault();
        e.shiftKey ? hist.redo() : hist.undo();
      } else if (mod && e.code === "KeyY") {
        if (isTextField(e.target)) return;
        e.preventDefault();
        hist.redo();
      } else if (e.altKey && e.code === "KeyL") {
        e.preventDefault();
        setViewLang((l) => NEXT_LANG[l]);
      } else if (e.key === "Escape") {
        setBig(null);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [hist.undo, hist.redo, waitingForTheme]);

  // ── Замечания ──
  const dataIssues = useMemo(() => (template && value ? checkPost(template, value.data, langs, assets) : []), [template, value?.data, viewLang, assets]);
  const onTileIssues = useCallback((key: string, issues: Issue[]) => {
    setTileIssues((m) => (JSON.stringify(m[key]) === JSON.stringify(issues) ? m : { ...m, [key]: issues }));
  }, []);
  const summary = useMemo(() => {
    const map = new Map<string, { issue: Issue; where: string[] }>();
    const add = (issue: Issue, where: string) => {
      const k = `${issue.severity}|${issue.message}`;
      const e = map.get(k) ?? { issue, where: [] };
      if (where && !e.where.includes(where)) e.where.push(where);
      map.set(k, e);
    };
    dataIssues.forEach((i) => add(i, ""));
    for (const f of shownFormats) {
      for (const l of langs) (tileIssues[`${f.id}:${l}`] ?? []).forEach((i) => add(i, `${f.title} · ${l.toUpperCase()}`));
    }
    return [...map.values()].sort((a, b) => (a.issue.severity === b.issue.severity ? 0 : a.issue.severity === "error" ? -1 : 1));
  }, [dataIssues, tileIssues, shownFormats, viewLang]);

  if (loadError) {
    return (
      <div className="page">
        <h2>Черновик не открылся</h2>
        <p className="form-error">{loadError}</p>
        <a className="btn" href="#/studio">К списку</a>
      </div>
    );
  }
  if (!value || !templates) return <div className="boot">Загрузка…</div>;
  if (!template) {
    return (
      <div className="page">
        <h2>Шаблон «{value.templateId}» не найден</h2>
        <p className="muted">Возможно, его отключили. Выберите другой шаблон, данные полей с тем же названием перенесутся.</p>
        <select onChange={(e) => e.target.value && switchTemplate(e.target.value)} defaultValue="">
          <option value="">Выберите шаблон…</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      </div>
    );
  }

  const base = { brand: brand.tokens, template, data: value.data, images, logos, assets };
  const title = name || postTitle(template, value.data);
  const copyReady = fontsReady && !waitingForTheme && !!assetList &&
    !Object.entries(imageUrls).some(([id, url])=>images[id]?.getAttribute("src")!==url) &&
    brand.logos.items.every(l=>!l.file || !!logos[l.id]);
  async function copyPost(format: FormatItem, lang: Lang, key: string) {
    if (copying) return;
    if (!window.ClipboardItem || !navigator.clipboard?.write) {
      toast("Откройте хаб в Chrome или Edge с доступом к буферу обмена", "error");
      return;
    }
    setCopying(key);
    try {
      const title = [name || postTitle(base.template,base.data),format.title,base.template.profileLogo?"":lang.toUpperCase()].filter(Boolean).join(" · ");
      const content = import("../studio/figmaClipboard").then(async ({figmaHtml}) =>
        new Blob([await figmaHtml({...base,format,lang,scale:1},title)],{type:"text/html"}));
      await Promise.all([navigator.clipboard.write([new ClipboardItem({"text/html":content})]),content]);
      toast("Скопировано. Вставьте в Figma через Ctrl+V или ⌘V");
    } catch (e) {
      toast((e as Error).name === "NotAllowedError" ? "Разрешите запись в буфер обмена и повторите" : "Ошибка копирования в Figma. "+(e as Error).message,"error");
    } finally {setCopying(null)}
  }
  const bigScale = big ? Math.min(1, (window.innerWidth * 0.86) / (big.format.width ?? 1080), (window.innerHeight * 0.78) / (big.format.height ?? 1080)) : 1;
  const toggleFormat = (id: string) => {
    const next = activeFmtIds.includes(id) ? activeFmtIds.filter((x) => x !== id) : [...activeFmtIds, id];
    setFmtIds(next.length ? next : activeFmtIds);
  };

  return (
    <div className="editor studio-editor">
      <ReleaseNotice status={status} busy={showExport || !!copying} retry={writer.flush} />
      {task && !taskError && <TaskBrief task={task} templates={allTemplates ?? []} />}
      <div className="editor-bar">
        <a className="btn ghost" href="#/studio" onClick={async e => {
          if (!writer.dirty() || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          const route = location.hash;
          await writer.flush();
          if (route !== location.hash) return;
          if (!writer.dirty()) location.hash = "#/studio";
          else if (loaded.current) toast("Не удалось сохранить последние правки. Повторите сохранение.", "error");
        }}>← Студия</a>
        <input className="name-input" value={name} placeholder={title} onChange={(e) => setName(e.target.value)} aria-label="Название поста" />
        {!STATIC && <span className="editor-author"><small>автор</small><AuthorChip login={author} /></span>}
        <select value={template.id} onChange={(e) => switchTemplate(e.target.value)} aria-label="Шаблон">
          {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
        <div className="spacer" />
        {status === "error" && <button className="btn ghost" onClick={writer.flush}>Сохранить снова</button>}
        <span className={`save-state ${status}`}>{status === "saving" ? "Сохраняю…" : status === "error" ? "Не сохранилось" : "Сохранено"}</span>
        <button className="btn ghost" onClick={hist.undo} disabled={!hist.canUndo} title="Отменить (Ctrl+Z)" aria-label="Отменить"><Icon name="undo" /></button>
        <button className="btn ghost" onClick={hist.redo} disabled={!hist.canRedo} title="Вернуть (Ctrl+Y или Ctrl+Shift+Z)" aria-label="Вернуть"><Icon name="redo" /></button>
        <Like kind="draft" id={draftId} />
        <button className="btn ghost" onClick={() => updateData((d) => ({ ...d, example: !d.example }), { separate: true })} title="Образцы показываются вверху студии">
          {value.data.example ? "Убрать из образцов" : "В образцы"}
        </button>
        <button className="btn ghost" onClick={duplicate} title="Создать копию" aria-label="Создать копию"><Icon name="copy" /></button>
        <button className="btn ghost danger" onClick={remove} title="Удалить черновик" aria-label="Удалить черновик"><Icon name="trash" /></button>
        <button className="btn primary" disabled={waitingForTheme} onClick={() => setShowExport(true)} title={waitingForTheme ? "Ожидаем загрузку изображений" : "Ctrl+E"}><Icon name="export" />Экспорт</button>
      </div>

      <div className="editor-body with-rail">
        <aside className="editor-form">
          <FieldsForm template={template} data={value.data} update={updateData} formatIds={activeFmtIds} assetNames={assetNames} assetCats={assetCats} />
        </aside>

        <section className="editor-preview">
          <div className="preview-bar">
            <div className="chips">
              {allFormats.map((f) => (
                <button key={f.id} className={`chip ${activeFmtIds.includes(f.id) ? "on" : ""}`} onClick={() => toggleFormat(f.id)}>
                  {f.title}<small>{f.width}×{f.height}</small>
                </button>
              ))}
            </div>
            {template.solidBg && !template.profileLogo && shownFormats.some(f=>f.height!>f.width!) && <button className={value.data.verticalFit===false?"chip":"chip on"} aria-pressed={value.data.verticalFit!==false} title="Подогнать картинку под текст в портрете и сторис" onClick={()=>updateData(d=>({...d,verticalFit:d.verticalFit===false}),{separate:true})}>Автоподгон по вертикали</button>}
            {shownFormats.length>0 && <button className="chip" onClick={()=>setFeed({format:shownFormats[0],lang:langs[0]})}><Icon name="preview" />В соцсетях</button>}
            <button className={guides ? "chip on" : "chip"} aria-pressed={guides} title={guides ? "Скрыть направляющие" : "Показать направляющие"} onClick={() => setGuides(!guides)}>
              <Icon name="guides" /><span className="sr-tool">Направляющие</span>
            </button>
            <button className={decorGrid ? "chip on" : "chip"} aria-pressed={decorGrid} title="Сетка абстракций подстраивается под формат. Крайние позиции совпадают с краями кадра. На экспорт не влияет." onClick={() => setDecorGrid(!decorGrid)}>
              <Icon name="grid" /><span className="sr-tool">Сетка абстракций</span>
            </button>
            <div className="zoom-ctl" title="Масштаб превью на экране: на экспорт не влияет">
              <button className="btn ghost" onClick={() => setZoom(zoom - ZOOM_STEP)} disabled={zoom <= ZOOM_MIN} aria-label="Уменьшить превью">–</button>
              <input type="range" min={ZOOM_MIN} max={ZOOM_MAX} step={ZOOM_STEP} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Масштаб превью" />
              <button className="btn ghost" onClick={() => setZoom(zoom + ZOOM_STEP)} disabled={zoom >= ZOOM_MAX} aria-label="Увеличить превью">+</button>
              <output>{zoom}%</output>
              <button className="btn ghost" onClick={() => setZoom(100)} disabled={zoom === 100} title="Вернуть 100%">Сброс</button>
            </div>
            {!template.profileLogo && <div className="chips seg" title="Alt+L">
              {(["ru", "en", "both"] as ViewLang[]).map((l) => (
                <button key={l} className={`chip ${viewLang === l ? "on" : ""}`} onClick={() => setViewLang(l)}>
                  {l === "both" ? "RU + EN" : l.toUpperCase()}
                </button>
              ))}
            </div>}
          </div>

          <div className={`summary ${summary.some((s) => s.issue.severity === "error") ? "bad" : summary.length ? "warn" : "ok"}`}>
            {summary.length === 0 ? (
              <span>Замечаний нет. Можно экспортировать.</span>
            ) : (
              <details open={summary.some((s) => s.issue.severity === "error")}>
                <summary>Замечаний: {summary.length}</summary>
                <ul className="issues">
                  {summary.map((g, i) => (
                    <li key={i} className={g.issue.severity}>
                      <span className={`badge ${g.issue.severity === "error" ? "bad" : "warn"}`}>{g.issue.severity === "error" ? "Ошибка" : "Замечание"}</span>
                      <div>{g.issue.message}{g.where.length > 0 && <small className="muted"> {g.where.join(", ")}</small>}</div>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          {!STATIC && !CLOUD && (value.data.motion?.presets ?? []).some((id) => !template.motion || template.motion.includes(id)) && shownFormats.length > 0 && (
            <MotionPlayer base={base} formats={shownFormats} lang={langs[0]} config={brand.motion ?? DEFAULT_MOTION} ready={fontsReady} />
          )}

          <div className="tiles zoomed">
            {shownFormats.flatMap((f) =>
              langs.map((l) => {
                const key = `${f.id}:${l}`;
                const bad = tileIssues[key]?.some((i) => i.severity === "error");
                const n = tileIssues[key]?.length ?? 0;
                const tileW = Math.round((f.width! > f.height! ? TILE_W_WIDE : TILE_W) * (zoom / 100));
                const dpr = Math.min(2, window.devicePixelRatio || 1);
                return (
                  <figure key={key} className={`tile ${bad ? "bad" : n ? "warn" : ""}`} style={{ width: tileW }}>
                    <button className="tile-canvas" style={template.profileLogo && f.id === "avatar" ? {borderRadius:"50%",overflow:"hidden"} : undefined} onClick={() => setBig({ format: f, lang: l })} aria-label={`Открыть ${f.title} ${l.toUpperCase()} крупно`}>
                      <PostCanvas
                        ready={fontsReady}
                        label={`${f.title} ${l.toUpperCase()}`}
                        args={{ ...base, format: f, lang: l, scale: Math.min(1, Math.max(0.4, (tileW * dpr) / f.width!)), placeholders: true }}
                        onIssues={(i) => onTileIssues(key, i)}
                      />
                      {guides && <Guides format={f} />}
                      {decorGrid && <DecorGrid format={f} />}
                    </button>
                    <figcaption>
                      <strong>{f.title}</strong>{!template.profileLogo && " · " + l.toUpperCase()} <small className="muted">{f.width}×{f.height}</small>
                      {n > 0 && <span className={`badge ${bad ? "bad" : "warn"}`}>{n}</span>}
                      <button className="chip" style={{marginLeft:8}} onClick={() => setFeed({format:f, lang:l})}>В соцсетях</button>
                      <button className="chip" disabled={!copyReady || copying!==null}
                        title={copyReady?"Скопировать этот макет по слоям для вставки через Ctrl+V":"Дождитесь загрузки шрифтов и изображений"}
                        onClick={()=>copyPost(f,l,key)}>{copying===key?"Копирую…":"Копировать в Figma"}</button>
                    </figcaption>
                  </figure>
                );
              }),
            )}
          </div>
        </section>

        <ExamplesRail template={template} excludeId={draftId} limit={8} storageKey="studio" />
      </div>

      {feed && <FeedPreview formats={allFormats} ready={fontsReady && !waitingForTheme && !Object.keys(imageUrls).some(id=>!images[id] && assets[id])} args={{...base,...feed,scale:1,placeholders:false}} close={() => setFeed(null)} />}
      {big && (
        <div className="modal-backdrop lightbox" onMouseDown={() => setBig(null)}>
          <div onMouseDown={(e) => e.stopPropagation()}>
            <div className="guided-preview">
              <PostCanvas ready={fontsReady} args={{ ...base, format: big.format, lang: big.lang, scale: bigScale, placeholders: true }} label="Крупный предпросмотр" />
              {guides && <Guides format={big.format} />}
              {decorGrid && <DecorGrid format={big.format} />}
            </div>
            <p className="muted center">{big.format.title} · {big.lang.toUpperCase()} · Esc, чтобы закрыть</p>
          </div>
        </div>
      )}

      {showExport && (
        <ExportDialog
          base={base}
          template={template}
          data={value.data}
          draftId={draftId}
          postName={title}
          allFormats={allFormats}
          initialFormats={activeFmtIds}
          initialLangs={template.profileLogo ? ["ru"] : ["ru", "en"]}
          onClose={() => setShowExport(false)}
          onDone={() => {}}
        />
      )}
    </div>
  );
}

function Guides({ format }: { format: FormatItem }) {
  const { x, y, w, h } = safeRect(format);
  return (
    <svg className="preview-guides" aria-hidden="true" viewBox={`0 0 ${format.width} ${format.height}`} preserveAspectRatio="none" fill="none" stroke="#52e6ff">
      <rect x={x} y={y} width={w} height={h} vectorEffect="non-scaling-stroke" />
      {[1 / 3, 1 / 2, 2 / 3].map((p) => (
        <g key={p} strokeDasharray={p === 0.5 ? undefined : "4 4"}>
          <line x1={format.width! * p} x2={format.width! * p} y2="100%" vectorEffect="non-scaling-stroke" />
          <line y1={format.height! * p} y2={format.height! * p} x2="100%" vectorEffect="non-scaling-stroke" />
        </g>
      ))}
    </svg>
  );
}

function DecorGrid({ format }: { format: FormatItem }) {
  const w = format.width!, h = format.height!;
  const grid = decorGridFor(w, h);
  return (
    <svg className="preview-guides" aria-hidden="true" viewBox={`0 0 ${format.width} ${format.height}`} preserveAspectRatio="none" stroke="#ffe388">
      {grid.x.map((p, i) => (
        <g key={p} strokeOpacity={p === 0 || p === 1 ? 0.9 : 0.55} strokeDasharray={p === 0 || p === 1 ? undefined : "3 4"}>
          <line x1={p * w} x2={p * w} y1={0} y2={h} vectorEffect="non-scaling-stroke" />
          <line y1={grid.y[i] * h} y2={grid.y[i] * h} x1={0} x2={w} vectorEffect="non-scaling-stroke" />
        </g>
      ))}
      {grid.y.map(row => grid.x.map(col => (
        <circle key={row + "-" + col} cx={col * w} cy={row * h} r={Math.min(w, h) * 0.009} fill="#ffe388" stroke="#302711" vectorEffect="non-scaling-stroke" />
      )))}
    </svg>
  );
}
