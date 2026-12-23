import { Icon } from "../components/Icon";
import { TaskLink } from "../studio/TaskBrief";
import { Like } from "../components/Likes";
import { useMemo, useState } from "react";
import { defaultPostData, postTitle, type PipelineTask, type Template } from "@gp/core";
import { api, CLOUD, STATIC, createDraft, deleteDraft, deleteExport, fetchDrafts, fetchExports, fetchTemplates, saveDraft, type DraftDto, type ExportDto } from "../api";
import { useBrand } from "../context";
import { useLive } from "../live";
import { AuthorChip } from "../components/Avatar";
import { OwnerSeg, useOwnerFilter } from "../components/OwnerFilter";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { logoUrls, useFontsReady, useImageMap } from "../studio/browser";
import { PostCanvas } from "../studio/PostCanvas";
import { PostThumb, useThumbAssets } from "../studio/PostThumb";
import { StudioEditor } from "./StudioEditor";

const fmtDate = (iso: string) => new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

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
  const examples = useMemo(() => keep((drafts ?? []).filter((d) => d.data?.example), (d) => d.author), [drafts, owner.mode, keep]);
  const plain = useMemo(() => keep((drafts ?? []).filter((d) => !d.data?.example), (d) => d.author), [drafts, owner.mode, keep]);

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

  async function remove(id: string) {
    if (!(await ask("Удалить черновик?"))) return;
    try {
      await deleteDraft(id);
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
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Студия постов</h1>
          <p className="muted">Выберите шаблон, заполните текст на русском и английском, проверьте превью во всех форматах и скачайте ZIP. Всё сохраняется автоматически.</p>
        </div>
        {CLOUD && <FigmaAccess />}
      </div>

      {error && <p className="form-error">{error}</p>}
      {!STATIC && <div className="owner-bar"><OwnerSeg mode={owner.mode} onChange={owner.set} label="Задачи, образцы и черновики" /><span className="muted">Задачи, образцы и черновики</span></div>}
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
                <strong>{tplById[d.templateId]?.title ?? d.templateId}</strong>
                {!STATIC && <AuthorChip login={d.author} />}
              </div>
            ))}
          </div>
        </>
      )}
      <h3 className={`sec-head ${draftsClosed ? "closed" : ""}`} onClick={toggleDrafts} role="button" aria-expanded={!draftsClosed} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && toggleDrafts()}>
        <b className="sec-chev" aria-hidden />Черновики{plain.length > 0 && <span className="muted"> · {plain.length}</span>}
      </h3>
      {!draftsClosed && drafts && plain.length === 0 && <div className="placeholder">{mineOnly ? "У вас пока нет черновиков. Переключите «Все», чтобы увидеть чужие." : "Черновиков пока нет. Они появятся, как только вы начнёте новый пост."}</div>}
      {!draftsClosed && plain.length > 0 && (
        <ul className="example-strip draft-strip" aria-label="Черновики">
          {plain.map((d) => {
            const template = tplById[d.templateId];
            const title = d.name || (template ? postTitle(template, d.data) : "Без названия");
            const category = template?.title ?? d.templateId;
            return (
              <li key={d.id} className="example-card draft-card">
                <a href={`#/studio/${d.id}`} className="draft-link" title={title + " · " + category}>
                  <span className="thumb-link">
                    {template ? <PostThumb assets={assets} template={template} data={d.data} logos={logos} ready={ready} size={168} /> : <span className="post-thumb" />}
                  </span>
                  <strong>{title}</strong>
                  <span className="muted">{category}</span>
                  <time className="muted" dateTime={d.updatedAt}>{fmtDate(d.updatedAt)}</time>
                  {!STATIC && <AuthorChip login={d.author} />}
                </a>
                <Like kind="draft" id={d.id} />
                <button className="x-del" title="Удалить черновик" aria-label={"Удалить черновик «" + title + "»"} onClick={() => remove(d.id)}>
                  <Icon name="trash" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <h3>Создать пост</h3>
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
