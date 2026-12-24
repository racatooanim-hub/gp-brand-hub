import { Icon } from "../components/Icon";
import { MarkerText } from "../components/MarkerText";
import { TaskLink } from "../studio/TaskBrief";
import { Like } from "../components/Likes";
import { useEffect, useMemo, useRef, useState } from "react";
import { defaultPostData, postTitle, type PipelineTask, type Template } from "@gp/core";
import { api, CLOUD, STATIC, archiveDraft, createDraft, deleteDraft, deleteExport, fetchDrafts, fetchExports, fetchTemplates, restoreDraft, saveDraft, type DraftDto, type ExportDto } from "../api";
import { useBrand } from "../context";
import { useLive } from "../live";
import { useProfiles } from "../profiles";
import { Avatar, AuthorChip } from "../components/Avatar";
import { OwnerSeg, useOwnerFilter } from "../components/OwnerFilter";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { logoUrls, useFontsReady, useImageMap } from "../studio/browser";
import { PostCanvas } from "../studio/PostCanvas";
import { PostThumb, useThumbAssets } from "../studio/PostThumb";
import { StudioEditor } from "./StudioEditor";

const fmtDate = (iso: string) => new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

function useStored<T extends string>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => (localStorage.getItem(key) as T) ?? initial);
  const set = (next: T) => {
    setV(next);
    try { localStorage.setItem(key, next); } catch { /* без сохранения */ }
  };
  return [v, set];
}

/** Сворачиваемый блок списка; состояние хранится в браузере */
function useCollapsed(id: string): [boolean, () => void] {
  const key = `gp.sec.${id}`;
  const [closed, setClosed] = useState(() => localStorage.getItem(key) === "1");
  const toggle = () =>
    setClosed((c) => {
      try { localStorage.setItem(key, c ? "0" : "1"); } catch { /* без сохранения */ }
      return !c;
    });
  return [closed, toggle];
}

export function StudioPage({ draftId }: { draftId?: string }) {
  return draftId ? <StudioEditor key={draftId} draftId={draftId} /> : <StudioHome />;
}

const NO_AUTHOR = "__none__";

function ProfileName({ login }: { login: string }) {
  return <>{useProfiles().profileOf(login).name}</>;
}

function AuthorFilter({ authors, value, onChange }: { authors: { login: string; n: number }[]; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  return (
    <div className="flt" ref={ref}>
      <button type="button" className="flt-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} title="Фильтр по автору">
        {value && value !== NO_AUTHOR ? <Avatar login={value} size={18} /> : null}
        <span>{value === "" ? "Все авторы" : value === NO_AUTHOR ? "Без автора" : <ProfileName login={value} />}</span>
        <b className="sec-chev" aria-hidden />
      </button>
      {open && (
        <div className="flt-menu" role="listbox" aria-label="Автор">
          <button type="button" role="option" aria-selected={value === ""} onClick={() => { onChange(""); setOpen(false); }}>
            <span>Все авторы</span>
          </button>
          {authors.map((a) => (
            <button type="button" key={a.login || "_"} role="option" aria-selected={value === (a.login || NO_AUTHOR)} onClick={() => { onChange(a.login || NO_AUTHOR); setOpen(false); }}>
              {a.login ? <Avatar login={a.login} size={18} /> : <span className="avatar-empty" />}
              <span>{a.login ? <ProfileName login={a.login} /> : "Без автора"}</span>
              <span className="muted">{a.n}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TemplateCard({ t, ready, onCreate, busy }: { t: Template; ready: boolean; onCreate: () => void; busy: boolean }) {
  const brand = useBrand();
  const logos = useImageMap(useMemo(() => logoUrls(brand), [brand]));
  const format = brand.formats.items.find((f) => t.formats.includes(f.id) && f.width && f.height);
  const data = useMemo(() => defaultPostData(t), [t]);
  return (
    <button className="tpl-card" onClick={onCreate} disabled={busy}>
      <div className="tpl-preview">
        {format && (
          <PostCanvas
            ready={ready}
            label={`Предпросмотр шаблона ${t.title}`}
            args={{ brand: brand.tokens, template: t, format, lang: "ru", data, images: {}, logos, assets: {}, scale: Math.min(0.4, 420 / format.width!), placeholders: true }}
          />
        )}
      </div>
      <div className="tpl-info">
        <strong>{t.title}</strong>
        <span className="muted">{t.description}</span>
        <span className="row wrap">
          <span className="badge">{t.formats.length} {t.formats.length === 1 ? "формат" : t.formats.length < 5 ? "формата" : "форматов"}</span>
          {t.brand === "conf" && <span className="badge ok">GP CONF</span>}
        </span>
      </div>
    </button>
  );
}

function StudioHome() {
  const brand = useBrand();
  const toast = useToast();
  const ask = useConfirm();
  const ready = useFontsReady(brand.tokens);
  const { data: templates, error } = useLive("templates", fetchTemplates);
  const assets = useThumbAssets();
  const tasks = useLive("pipeline", () => STATIC ? Promise.resolve([]) : api<PipelineTask[]>("/api/pipeline"));
  const { data: drafts, reload: reloadDrafts } = useLive("drafts", fetchDrafts);
  const { data: exports, reload: reloadExports } = useLive([], fetchExports);
  const [busy, setBusy] = useState(false);
  const [draftsClosed, toggleDrafts] = useCollapsed("drafts");
  const [exportsClosed, toggleExports] = useCollapsed("exports");
  const [view, setView] = useStored<"active" | "archive">("gp.drafts.view", "active");
  const [q, setQ] = useStored<string>("gp.drafts.q", "");
  const [fAuthor, setFAuthor] = useStored<string>("gp.drafts.author", "");
  const [fTpl, setFTpl] = useStored<string>("gp.drafts.tpl", "");
  const [archivedNow, setArchivedNow] = useState<DraftDto | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  const tplById = useMemo(() => Object.fromEntries((templates ?? []).map((t) => [t.id, t])), [templates]);
  const logos = useImageMap(useMemo(() => logoUrls(brand), [brand]));

  async function create(t: Template) {
    setBusy(true);
    try {
      const d = await createDraft(t.id, defaultPostData(t));
      location.hash = `#/studio/${d.id}`;
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  }

  const owner = useOwnerFilter("studio");
  const { keep } = owner;
  const mineOnly = owner.mode === "mine";
  const active = keep(tasks.data?.filter(t => t.stage !== "done") ?? [], t => t.createdBy);
  const examples = useMemo(() => keep((drafts ?? []).filter((d) => d.data?.example && !d.archivedAt), (d) => d.author), [drafts, owner.mode, keep]);

  const needle = q.trim().toLowerCase();
  const matches = useMemo(() => {
    const textCache = new Map<string, string>();
    const textOf = (d: DraftDto) => {
      let t = textCache.get(d.id + d.updatedAt);
      if (t === undefined) {
        const parts: string[] = [d.name ?? ""];
        const tpl = tplById[d.templateId];
        if (tpl) parts.push(postTitle(tpl, d.data));
        const walk = (v: unknown) => {
          if (typeof v === "string") parts.push(v);
          else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x);
        };
        walk((d.data as { fields?: unknown })?.fields ?? {});
        t = parts.join("\n").toLowerCase();
        textCache.set(d.id + d.updatedAt, t);
      }
      return t;
    };
    return (d: DraftDto) =>
      (!needle || textOf(d).includes(needle)) &&
      (!fAuthor || (d.author || "") === (fAuthor === NO_AUTHOR ? "" : fAuthor)) &&
      (!fTpl || d.templateId === fTpl);
  }, [needle, fAuthor, fTpl, tplById]);

  const plainAll = useMemo(() => keep((drafts ?? []).filter((d) => !d.data?.example && !d.archivedAt), (d) => d.author), [drafts, owner.mode, keep]);
  const archivedAll = useMemo(() => keep((drafts ?? []).filter((d) => !!d.archivedAt), (d) => d.author), [drafts, owner.mode, keep]);
  const plain = useMemo(() => plainAll.filter(matches), [plainAll, matches]);
  const archived = useMemo(() => archivedAll.filter(matches), [archivedAll, matches]);

  const authors = useMemo(() => {
    const set = new Map<string, number>();
    for (const d of view === "active" ? plainAll : archivedAll) set.set(d.author || "", (set.get(d.author || "") ?? 0) + 1);
    return [...set.entries()].map(([login, n]) => ({ login, n })).sort((a, b) => b.n - a.n);
  }, [plainAll, archivedAll, view]);
  const tplOptions = useMemo(() => {
    const set = new Map<string, string>();
    for (const d of view === "active" ? plainAll : archivedAll) if (!set.has(d.templateId)) set.set(d.templateId, tplById[d.templateId]?.title ?? d.templateId);
    return [...set.entries()].sort((a, b) => a[1].localeCompare(b[1], "ru"));
  }, [plainAll, archivedAll, view, tplById]);
  const filtersOn = !!(needle || fAuthor || fTpl);
  const resetFilters = () => { setQ(""); setFAuthor(""); setFTpl(""); };

  async function unmark(d: DraftDto) {
    try {
      await saveDraft(d.id, { data: { ...d.data, example: false } });
      reloadDrafts();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function reopen(x: ExportDto) {
    try {
      const d = await createDraft(x.templateId, x.data, x.name);
      location.hash = `#/studio/${d.id}`;
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function archive(d: DraftDto) {
    try {
      await archiveDraft(d.id);
      if (undoTimer.current) clearTimeout(undoTimer.current);
      setArchivedNow(d);
      undoTimer.current = setTimeout(() => setArchivedNow(null), 6000);
      reloadDrafts();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function restore(d: DraftDto) {
    try {
      await restoreDraft(d.id);
      if (archivedNow?.id === d.id) setArchivedNow(null);
      reloadDrafts();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function remove(d: DraftDto) {
    const title = d.name || (tplById[d.templateId] ? postTitle(tplById[d.templateId], d.data) : "черновик");
    if (!(await ask(`Удалить «${title}» навсегда? Восстановить его будет нельзя.`))) return;
    try {
      await deleteDraft(d.id);
      reloadDrafts();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeExport(id: string) {
    if (!(await ask("Удалить экспорт из истории вместе с файлами? Это нельзя отменить."))) return;
    try {
      await deleteExport(id);
      reloadExports();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    <div className="page studio-page">
      <div className="page-head">
        <div>
          <h1>Студия <MarkerText>постов</MarkerText></h1>
          <p className="muted">Выберите шаблон, заполните текст на русском и английском, проверьте превью во всех форматах и скачайте ZIP. Всё сохраняется автоматически.</p>
        </div>
        {CLOUD && <FigmaAccess />}
      </div>

      {error && <p className="form-error">{error}</p>}
      {!STATIC && <div className="owner-bar"><OwnerSeg mode={owner.mode} onChange={owner.set} label="Задачи, образцы и черновики" /></div>}
      {active.length > 0 && <section className="studio-tasks">
        <h3><a href="#/pipeline">Задачи · {active.length}</a></h3>
        <div>{active.map(task => <article key={task.id}>
          <div><strong>{task.templateId ? tplById[task.templateId]?.title ?? "Вид поста" : "Задача"}</strong>
            <p>{task.text}</p><AuthorChip login={task.createdBy} /></div>
          <TaskLink task={task} templates={templates ?? []} reload={tasks.reload} exists={!!drafts?.some(d => d.id==="task_"+task.id)} />
        </article>)}</div>
      </section>}
      {mineOnly && drafts && examples.length === 0 && <p className="muted">Ваших образцов пока нет.</p>}
      {examples.length > 0 && (
        <>
          <h3>Образцы<span className="muted"> · {examples.length}</span></h3>
          <div className="example-strip">
            {examples.map((d) => (
              <div key={d.id} className="example-card">
                <a href={`#/studio/${d.id}`} className="thumb-link" title="Открыть пример">
                  {tplById[d.templateId] ? <PostThumb assets={assets} template={tplById[d.templateId]} data={d.data} logos={logos} ready={ready} size={168} /> : <span className="post-thumb" />}
                  <button
                    className="x-del"
                    title="Убрать из образцов"
                    aria-label="Убрать из образцов"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void unmark(d);
                    }}
                  >
                    <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" /></svg>
                  </button>
                </a>
                <Like kind="draft" id={d.id} />
                <strong title={tplById[d.templateId]?.title}>{d.name || (tplById[d.templateId] ? postTitle(tplById[d.templateId], d.data) : d.templateId)}</strong>
                {!STATIC && <AuthorChip login={d.author} />}
              </div>
            ))}
          </div>
        </>
      )}
      <h3 className={`sec-head ${draftsClosed ? "closed" : ""}`} onClick={toggleDrafts} role="button" aria-expanded={!draftsClosed} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && toggleDrafts()}>
        <b className="sec-chev" aria-hidden /><MarkerText>{view === "active" ? "Черновики" : "Архив"}</MarkerText>
        {view === "active"
          ? plain.length > 0 && <span className="muted"> · {filtersOn ? `${plain.length} из ${plainAll.length}` : plain.length}</span>
          : archived.length > 0 && <span className="muted"> · {filtersOn ? `${archived.length} из ${archivedAll.length}` : archived.length}</span>}
      </h3>
      {!draftsClosed && (
        <>
          <div className="draft-tools">
            <div className="owner-seg" role="radiogroup" aria-label="Список черновиков">
              {([["active", "Черновики"], ["archive", `Архив${archivedAll.length ? ` (${archivedAll.length})` : ""}`]] as const).map(([id, title]) => (
                <button key={id} type="button" role="radio" aria-checked={view === id} className={view === id ? "on" : ""} onClick={() => setView(id)}>{title}</button>
              ))}
            </div>
            <input className="draft-search" type="search" placeholder="Поиск по названию и тексту" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск по черновикам" />
            {!STATIC && <AuthorFilter authors={authors} value={fAuthor} onChange={setFAuthor} />}
            <select value={fTpl} onChange={(e) => setFTpl(e.target.value)} aria-label="Фильтр по типу поста" title="Тип поста">
              <option value="">Все типы</option>
              {tplOptions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </select>
            {filtersOn && <button type="button" className="btn ghost small" onClick={resetFilters}>Сбросить</button>}
          </div>
          {archivedNow && (
            <div className="undo-bar" role="status">
              <span>Черновик «{archivedNow.name || (tplById[archivedNow.templateId] ? postTitle(tplById[archivedNow.templateId], archivedNow.data) : archivedNow.templateId)}» в архиве</span>
              <button type="button" className="btn ghost small" onClick={() => restore(archivedNow)}>Отменить</button>
            </div>
          )}
        </>
      )}
      {!draftsClosed && drafts && view === "active" && plain.length === 0 && (
        <div className="placeholder">{plainAll.length > 0 ? "По фильтрам ничего не нашлось. Попробуйте сбросить фильтры." : mineOnly ? "У вас пока нет черновиков. Переключите «Все», чтобы увидеть чужие." : "Черновиков пока нет. Они появятся, как только вы начнёте новый пост."}</div>
      )}
      {!draftsClosed && drafts && view === "archive" && archived.length === 0 && (
        <div className="placeholder">{archivedAll.length > 0 ? "По фильтрам ничего не нашлось. Попробуйте сбросить фильтры." : "Архив пуст. Отправленные в архив черновики появятся здесь."}</div>
      )}
      {!draftsClosed && view === "active" && plain.length > 0 && (
        <ul className="example-strip draft-strip" aria-label="Черновики">
          {plain.map((d) => (
            <DraftCard key={d.id} d={d} tpl={tplById[d.templateId]} assets={assets} logos={logos} ready={ready} onAction={() => archive(d)} actionTitle="В архив" />
          ))}
        </ul>
      )}
      {!draftsClosed && view === "archive" && archived.length > 0 && (
        <ul className="example-strip draft-strip" aria-label="Архив">
          {archived.map((d) => (
            <DraftCard key={d.id} d={d} tpl={tplById[d.templateId]} assets={assets} logos={logos} ready={ready} archived onAction={() => restore(d)} onDelete={() => remove(d)} />
          ))}
        </ul>
      )}

      <h3><MarkerText>Создать пост</MarkerText></h3>
      <div className="tpl-grid">
        {templates?.map((t) => <TemplateCard key={t.id} t={t} ready={ready} busy={busy} onCreate={() => create(t)} />)}
      </div>
      {templates && templates.length === 0 && <div className="placeholder">В папке templates нет включённых шаблонов.</div>}

      <h3 className={`sec-head ${exportsClosed ? "closed" : ""}`} onClick={toggleExports} role="button" aria-expanded={!exportsClosed} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && toggleExports()}>
        <b className="sec-chev" aria-hidden />История экспортов
      </h3>
      {!exportsClosed && exports && exports.length === 0 && <div className="placeholder">Экспортов пока нет.</div>}
      {!exportsClosed && <ul className="rows">
        {exports?.map((x) => {
          const thumbs = x.files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name)).slice(0, 4);
          return (
            <li key={x.id}>
              {tplById[x.templateId] ? (
                <PostThumb assets={assets} template={tplById[x.templateId]} data={x.data} logos={logos} ready={ready} />
              ) : (
                <div className="thumbs">
                  {thumbs.map((f) => <img key={f.name} src={`/files/exports/${x.id}/${encodeURIComponent(f.name)}`} alt="" loading="lazy" />)}
                </div>
              )}
              <div className="row-main">
                <strong>{x.name || tplById[x.templateId]?.title || x.templateId}</strong>
                <span className="muted">{fmtDate(x.createdAt)} · файлов: {STATIC ? (x as ExportDto & { count?: number }).count ?? 0 : x.files.length}</span>
                {!STATIC && <AuthorChip login={x.author} />}
              </div>
              <Like kind="export" id={x.id} />
              {!STATIC && <a className="btn ghost" href={`/api/exports/${x.id}/zip`}>ZIP</a>}
              <button className="btn ghost" onClick={() => reopen(x)}>Открыть как новый черновик</button>
              <button className="btn ghost danger" onClick={() => removeExport(x.id)}>Удалить</button>
            </li>
          );
        })}
      </ul>}
    </div>
  );
}

function DraftCard({ d, tpl, assets, logos, ready, archived, onAction, onDelete, actionTitle }: {
  d: DraftDto;
  tpl?: Template;
  assets: ReturnType<typeof useThumbAssets>;
  logos: ReturnType<typeof useImageMap>;
  ready: boolean;
  archived?: boolean;
  onAction: () => void;
  onDelete?: () => void;
  actionTitle?: string;
}) {
  const title = d.name || (tpl ? postTitle(tpl, d.data) : "Без названия");
  const category = tpl?.title ?? d.templateId;
  const thumb = tpl ? <PostThumb assets={assets} template={tpl} data={d.data} logos={logos} ready={ready} size={168} /> : <span className="post-thumb" />;
  return (
    <li className="example-card draft-card">
      {archived ? (
        <div className="draft-link" title={title + " · " + category}>
          <span className="thumb-link">{thumb}</span>
          <strong>{title}</strong>
          <span className="muted">{category}</span>
          <time className="muted" dateTime={d.archivedAt ?? d.updatedAt}>в архиве {fmtDate(d.archivedAt ?? d.updatedAt)}</time>
          {!STATIC && <AuthorChip login={d.archivedBy || d.author} prefix="архив" />}
        </div>
      ) : (
        <a href={`#/studio/${d.id}`} className="draft-link" title={title + " · " + category}>
          <span className="thumb-link">{thumb}</span>
          <strong>{title}</strong>
          <span className="muted">{category}</span>
          <time className="muted" dateTime={d.updatedAt}>изменён {fmtDate(d.updatedAt)}</time>
          {!STATIC && <AuthorChip login={d.author} />}
        </a>
      )}
      <Like kind="draft" id={d.id} />
      {archived && (
        <div className="draft-actions">
          <button className="btn ghost small" onClick={onAction}>Вернуть</button>
          {onDelete && <button className="btn ghost small danger" onClick={onDelete}>Удалить навсегда</button>}
        </div>
      )}
      {!archived && (
        <button className="x-del" title={actionTitle} aria-label={`${actionTitle}: «${title}»`} onClick={onAction}>
          <Icon name="archive" />
        </button>
      )}
    </li>
  );
}

function FigmaAccess() {
  const [key, setKey] = useState("");
  const [status, setStatus] = useState("");
  async function connect() {
    setStatus("Подключаем…");
    try {
      const result = await api<{key: string}>("/api/figma/key", {method:"POST"});
      setKey(result.key);
      try {
        await navigator.clipboard.writeText(result.key);
        setStatus("Ключ скопирован");
      } catch {
        setStatus("Скопируйте ключ вручную");
      }
    } catch { setStatus("Не удалось получить ключ"); }
  }
  return <div style={{maxWidth:280,flexShrink:0}}>
    <button className="chip" onClick={connect}>Ключ для плагина Figma Desktop</button>
    <div role="status">{status}</div>
    {key && <>
      <input type="password" aria-label="Ключ Figma" readOnly value={key} onFocus={e=>e.target.select()} />
      <button className="chip" onClick={()=>{setKey("");setStatus("")}}>Скрыть</button>
      <p className="muted">Для копирования из редактора через Ctrl+V ключ не нужен. Вставьте ключ в плагин GamePush Brand Hub. Он даёт доступ к чтению постов и ассетов на 30 минут. Не делитесь им.</p>
    </>}
  </div>;
}
