import { MarkerText } from "../components/MarkerText";
import { TaskLink, useOpenInStudio } from "../studio/TaskBrief";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { postTitle, type PipelineTask, type Template } from "@gp/core";
import { api, fetchAllTemplates, fetchDrafts } from "../api";
import { useBrand } from "../context";
import { useLive } from "../live";
import { Avatar, AuthorChip } from "../components/Avatar";
import { OwnerSeg, useOwnerFilter } from "../components/OwnerFilter";
import { useMe, useProfiles } from "../profiles";
import { useToast } from "../toast";
import { logoUrls, useFontsReady, useImageMap } from "../studio/browser";
import { PostThumb, useThumbAssets } from "../studio/PostThumb";
import "./pipeline.css";

const stages = [
  ["new", "Заявка", "Прикрепите фото или подготовьте картинку и загрузите её в ассеты."],
  ["ready", "Сборка", "Любой участник может собрать пост в студии в выбранных форматах."],
  ["done", "Готово", "При завершении можно прикрепить пост из студии."],
] as const;
const POST_FORMATS = ["square", "portrait", "story", "wide"];

const shortDate = (d: Date) => d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" }).replace(/\.$/, "");
const today = () => {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};

function Dots() {
  return <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="currentColor"><circle cx="3.5" cy="9" r="1.6" /><circle cx="9" cy="9" r="1.6" /><circle cx="14.5" cy="9" r="1.6" /></svg>;
}

function Menu({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const items = [...root.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? []];
        if (!items.length) return;
        e.preventDefault();
        const at = items.indexOf(document.activeElement as HTMLElement);
        items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  return <div className="task-menu" ref={root}>
    <button ref={trigger} type="button" className="task-more" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}><Dots /></button>
    {open && <div className="task-menu-list" role="menu" aria-label={label}>{children(() => setOpen(false))}</div>}
  </div>;
}

function StudioItem({ task, templates, reload, exists, close }: { task: PipelineTask; templates: Template[]; reload: () => void; exists: boolean; close: () => void }) {
  const { busy, open } = useOpenInStudio(task, reload);
  const selected = templates.find(t => t.id === task.templateId);
  if (exists) return <a role="menuitem" href={"#/studio/task_" + task.id} onClick={close}>Открыть в студии</a>;
  if (!selected) return <label className="task-menu-field"><span>Открыть в студии</span>
    <select className="task-choice" aria-label="Вид поста для студии" value="" disabled={busy || !templates.length} onChange={e => { close(); void open(e.target.value); }}>
      <option value="" disabled>Выбрать вид поста</option>
      {templates.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
    </select></label>;
  return <button role="menuitem" disabled={busy} onClick={() => { close(); void open(); }}>Открыть в студии</button>;
}

function TaskText({ text }: { text: string }) {
  const [full, setFull] = useState(false);
  const [clipped, setClipped] = useState(false);
  const el = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const node = el.current;
    if (node && !full) setClipped(node.scrollHeight > node.clientHeight + 1);
  }, [text, full]);
  return <>
    <p ref={el} className={full ? "task-text full" : "task-text"}>{text}</p>
    {(clipped || full) && <button type="button" className="link-btn" aria-expanded={full} onClick={() => setFull(f => !f)}>{full ? "Свернуть" : "Показать полностью"}</button>}
  </>;
}

export function PipelinePage() {
  const tasks = useLive("pipeline", () => api<PipelineTask[]>("/api/pipeline"));
  const drafts = useLive("drafts", fetchDrafts);
  const templates = useLive("templates", fetchAllTemplates);
  const brand = useBrand();
  const ready = useFontsReady(brand.tokens);
  const assets = useThumbAssets();
  const logos = useImageMap(useMemo(() => logoUrls(brand), [brand]));
  const [text, setText] = useState("");
  const [formats, setFormats] = useState<string[]>([]);
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!image) { setPreview(""); return; }
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  const [templateId,setTemplateId] = useState("");
  const available = templates.data?.filter(t => !t.archived && t.enabled !== false) ?? [];
  const selected = available.find(t => t.id === templateId);
  const choices = brand.formats.items.filter(f => f.width && f.height && f.id !== "slide" && (!selected || selected.formats.includes(f.id)));
  const mainChoices = choices.filter(f => POST_FORMATS.includes(f.id));
  const moreChoices = choices.filter(f => !POST_FORMATS.includes(f.id));
  const [creating, setCreating] = useState(false);
  const [moreFormats, setMoreFormats] = useState(false);
  const showMore = moreFormats || moreChoices.some(f => formats.includes(f.id));
  const me = useMe();
  const { profileOf } = useProfiles();
  const [picker, setPicker] = useState<PipelineTask | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const owner = useOwnerFilter();
  const postOwner = useOwnerFilter();
  const [query, setQuery] = useState("");
  function openPicker(task: PipelineTask) {
    drafts.reload();
    postOwner.set("all");
    setQuery("");
    setPicker(task);
  }
  const taskPost = "task_" + picker?.id;
  const needle = query.trim().toLowerCase();
  const posts = picker && drafts.data && postOwner.keep(drafts.data, d => d.author)
    .filter(d => {
      if (d.archivedAt) return false;
      if (!needle) return true;
      const template = templates.data?.find(t => t.id === d.templateId);
      return [d.name, template?.title, template && postTitle(template, d.data), d.author,
        d.author && profileOf(d.author).name].some(value => value?.toLowerCase().includes(needle));
    })
    .sort((a, b) => Number(b.id === taskPost) - Number(a.id === taskPost));
  const sample = (id: string, size = 86) => {
    const draft = drafts.data?.find(d => d.id === id);
    const template = templates.data?.find(t => t.id === draft?.templateId);
    if (!draft) return drafts.data ? "Пост недоступен" : "Загрузка…";
    if (!template) return draft.name || draft.templateId;
    return <><PostThumb assets={assets} template={template} data={draft.data} logos={logos} ready={ready} size={size} />
      <span><strong>{template.title}</strong><br />{draft.name || postTitle(template, draft.data)}
        <br /><small>{draft.author ? profileOf(draft.author).name : "Без автора"}{draft.data.example && " · Образец"}{draft.id === taskPost && " · Из этой задачи"}</small></span></>;
  };
  const [deleting,setDeleting] = useState<PipelineTask | null>(null);
  async function remove(task: PipelineTask) {
    setBusy(true);
    try {
      await api("/api/pipeline/"+task.id+"?revision="+task.revision,{method:"DELETE"});
      toast("Заявка удалена");
    } catch (e) {
      toast((e as Error).message,"error");
    } finally { setDeleting(null); tasks.reload(); setBusy(false); }
  }
  async function patch(task: PipelineTask, fields: { assignee?: string | null; due?: string | null }) {
    if (busy) return;
    setBusy(true);
    try {
      await api("/api/pipeline/" + task.id, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: task.revision, ...fields }),
      });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally { tasks.reload(); setBusy(false); }
  }
  async function save(task?: PipelineTask, stage?: PipelineTask["stage"], example?: string) {
    if (busy) return;
    setBusy(true);
    try {
      if (task) {
        await api("/api/pipeline/" + task.id, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revision: task.revision, stage, example }),
        });
      } else {
        const form = new FormData();
        form.set("text", text);
        if (templateId) form.set("templateId",templateId);
        for (const id of formats) form.append("format", id);
        if (image) form.set("image", image);
        await api("/api/pipeline", { method: "POST", body: form });
        setText("");
        setTemplateId("");
        setFormats([]);
        setImage(null);
        setCreating(false);
      }
      setPicker(null);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally { tasks.reload(); setBusy(false); }
  }
  const chip = (f: typeof choices[number]) => {
    const picked = formats.includes(f.id);
    return <button key={f.id} type="button" className={picked ? "chip on" : "chip"} aria-pressed={picked}
      onClick={() => setFormats(list => picked ? list.filter(id => id !== f.id) : [...list, f.id])}>
      {f.title} <small>{f.width}×{f.height}</small>
    </button>;
  };
  return <div className="page hub-page tasks-page pipeline">
    <div className="page-head pipeline-head">
      <h1><MarkerText>Задачи</MarkerText></h1>
      <div className="pipeline-tools">
        <OwnerSeg mode={owner.mode} onChange={owner.set} label="Задачи" />
        <button type="button" className="btn primary" onClick={() => { setMoreFormats(false); setCreating(true); }}>Новая заявка</button>
      </div>
    </div>
    {tasks.error && <p role="alert">{tasks.error}</p>}
    <div className="pipeline-columns">{stages.map(([id, name, hint], i) => {
      const group = tasks.data && owner.keep(tasks.data.filter(t => t.stage === id), t => t.createdBy);
      return <section key={id} className={"stage-" + id}><h2 title={hint}><small>0{i + 1}</small> {name} <span>{group?.length ?? 0}</span></h2>
        {group?.map(task => {
          const exists = !!drafts.data?.some(d => d.id === "task_" + task.id);
          const kind = task.templateId ? templates.data?.find(t => t.id === task.templateId)?.title ?? task.templateId : "Вид поста не выбран";
          const overdue = !!task.due && task.due < today() && id !== "done";
          const mine = !!me && task.assignee === me.login;
          const created = new Date(task.created);
          return <article key={task.id} className="task-card">
            <div className="task-top">
              <strong className={task.templateId ? "task-kind" : "task-kind none"}>{kind}</strong>
              <time className="task-date" dateTime={created.toISOString()} title={created.toLocaleString("ru-RU")}>{shortDate(created)}</time>
            </div>
            <TaskText text={task.text} />
            {(task.attachment || !!task.formats?.length) && <div className="task-media">
              {task.attachment && <a className="task-thumb" href={"/api/pipeline/" + task.id + "/image"} target="_blank" rel="noopener noreferrer" title={task.attachment.name}>
                <img src={"/api/pipeline/" + task.id + "/image"} alt={task.attachment.name} loading="lazy" />
              </a>}
              {!!task.formats?.length && <div className="pipeline-tags">{task.formats.map(fid => <span key={fid}>{brand.formats.items.find(f => f.id === fid)?.title ?? fid}</span>)}</div>}
            </div>}
            {task.example && <a className="task-sample" href={"#/studio/" + task.example}>{sample(task.example, 56)}</a>}
            <div className="task-foot">
              <div className="task-people">
                <AuthorChip login={task.createdBy} prefix="Автор" />
                {task.assignee && <Avatar login={task.assignee} size={24} title={"Исполнитель: " + profileOf(task.assignee).name} />}
                {task.due && <span className={overdue ? "task-due overdue" : "task-due"} title={overdue ? "Срок прошёл" : "Срок"}>до {shortDate(new Date(task.due + "T00:00:00"))}</span>}
              </div>
              <div className="task-actions">
                {id === "new" && <button className="btn primary" disabled={busy} onClick={() => save(task, "ready")}>Картинка готова</button>}
                {id === "ready" && (exists
                  ? <button className="btn primary" disabled={busy} onClick={() => { openPicker(task); }}>Завершить</button>
                  : <TaskLink task={task} templates={available} reload={tasks.reload} exists={false} className="btn primary" />)}
                {id === "done" && <button className="btn primary" disabled={busy} onClick={() => { openPicker(task); }}>{task.example ? "Заменить пост" : "Прикрепить пост"}</button>}
                <Menu label="Действия с задачей">{close => <>
                  <StudioItem task={task} templates={available} reload={tasks.reload} exists={exists} close={close} />
                  <a role="menuitem" href="#/assets" onClick={close}>Ассеты</a>
                  {task.attachment && <a role="menuitem" download={task.attachment.name} href={"/api/pipeline/" + task.id + "/image"} onClick={close}>Скачать картинку</a>}
                  {id === "ready" && !exists && <button role="menuitem" disabled={busy} onClick={() => { close(); openPicker(task); }}>Завершить</button>}
                  {me && <button role="menuitem" disabled={busy} onClick={() => { close(); void patch(task, { assignee: mine ? null : me.login }); }}>{mine ? "Снять назначение" : "Назначить на меня"}</button>}
                  {!mine && task.assignee && <button role="menuitem" disabled={busy} onClick={() => { close(); void patch(task, { assignee: null }); }}>Снять назначение</button>}
                  <label className="task-menu-field"><span>Срок</span>
                    <span className="task-date-row">
                      <input type="date" aria-label="Срок" value={task.due ?? ""} disabled={busy} onChange={e => void patch(task, { due: e.target.value || null })} />
                      {task.due && <button type="button" className="task-clear" aria-label="Убрать срок" disabled={busy} onClick={() => void patch(task, { due: null })}>×</button>}
                    </span></label>
                  {id !== "new" && <button role="menuitem" disabled={busy} onClick={() => { close(); void save(task, id === "done" ? "ready" : "new"); }}>{id === "done" ? "Вернуть в сборку" : "Вернуть в заявки"}</button>}
                  <button role="menuitem" className="danger" disabled={busy} onClick={() => { close(); setDeleting(task); }}>Удалить</button>
                </>}</Menu>
              </div>
            </div>
          </article>;
        })}
        {!group?.length && <div className="pipeline-empty">{tasks.data ? "Пока пусто" : "Загрузка…"}</div>}
      </section>;
    })}</div>
    {creating && <dialog className="pipeline-picker task-new" aria-label="Новая заявка" onCancel={() => setCreating(false)} onClick={e => { if (e.target === e.currentTarget && !busy) setCreating(false); }} ref={el => { if (el && !el.open) el.showModal(); }}>
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <h2>Новая заявка</h2>
        <label htmlFor="request-text">Текст</label>
        <textarea id="request-text" rows={4} maxLength={5000} required disabled={busy} value={text} autoFocus
          placeholder="Текст поста и пожелания к картинке" onChange={e => setText(e.target.value)} />
        <label htmlFor="task-template">Вид поста</label>
        <select id="task-template" className="task-choice" value={templateId} disabled={busy} onChange={e => {
          const tid = e.target.value;
          const template = available.find(t => t.id === tid);
          setTemplateId(tid);
          if (template) setFormats(list => list.filter(f => template.formats.includes(f)));
        }}>
          <option value="">Выбрать позже</option>
          {available.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
        <fieldset disabled={busy}>
          <legend>Нужные форматы <small className="muted">Можно выбрать несколько</small></legend>
          <div className="row wrap">{mainChoices.map(chip)}</div>
          {moreChoices.length > 0 && <>
            <button type="button" className="link-btn" aria-expanded={showMore} onClick={() => setMoreFormats(v => !v)}>
              {showMore ? "Скрыть остальные форматы" : "Ещё форматы"}
            </button>
            {showMore && <div className="row wrap">{moreChoices.map(chip)}</div>}
          </>}
        </fieldset>
        <input hidden ref={input} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
          onChange={async e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > 12 * 1024 * 1024) return toast("Картинка должна быть до 12 МБ", "error");
            setBusy(true);
            try {
              const decoded = await createImageBitmap(file);
              decoded.close();
              setImage(file);
            } catch { toast("Не удалось открыть картинку. Выберите JPG, PNG или WebP.", "error"); }
            finally { setBusy(false); }
          }}/>
        <div className="pipeline-upload">
          {preview && <img src={preview} alt="Вложение" />}
          <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>{image ? "Заменить" : "Прикрепить картинку"}</button>
          {image ? <button className="btn" type="button" disabled={busy} onClick={() => setImage(null)}>Убрать</button> : <small className="muted">JPG, PNG, WebP до 12 МБ</small>}
        </div>
        <footer className="row wrap">
          <button type="button" className="btn" disabled={busy} onClick={() => setCreating(false)}>Отмена</button>
          <button className="btn primary" disabled={!text.trim() || busy}>Добавить заявку</button>
        </footer>
      </form>
    </dialog>}
    {deleting && <dialog className="pipeline-picker" aria-label="Удалить заявку" onCancel={() => setDeleting(null)} ref={el=>{if(el&&!el.open)el.showModal();}}>
      <h3>Удалить заявку?</h3>
      <p style={{overflowWrap:"anywhere"}}>{deleting.text.slice(0,160)}{deleting.text.length>160?"…":""}</p>
      <p>Заявка{deleting.attachment?" и прикреплённая картинка исчезнут":" исчезнет"} без возможности восстановления. Черновики и образцы сохранятся.</p>
      <footer className="row wrap">
        <button autoFocus className="btn" disabled={busy} onClick={()=>setDeleting(null)}>Отмена</button>
        <button className="btn danger" disabled={busy} onClick={()=>void remove(deleting)}>Удалить заявку</button>
      </footer>
    </dialog>}
    {picker && <dialog className="pipeline-picker" ref={el => { if (el && !el.open) el.showModal(); }} onCancel={() => setPicker(null)}>
      <h2>{picker.stage === "done" ? "Пост задачи" : "Завершить задачу"}</h2>
      <p>Выберите пост из черновиков или образцов.</p>
      <section className="row wrap post-filters">
        <OwnerSeg mode={postOwner.mode} onChange={postOwner.set} label="Посты для задачи" />
        <input type="search" aria-label="Поиск поста" placeholder="Название или автор" value={query} onChange={e => setQuery(e.target.value)} />
      </section>
      <div key={postOwner.mode + query}>{posts?.map(d => <button key={d.id} className="pipeline-sample" disabled={busy} onClick={() => save(picker, "done", d.id)}>{sample(d.id)}</button>)}
        {!posts?.length && <p>{drafts.error || (!posts ? "Загрузка…" : needle ? "Посты не найдены." : postOwner.mode === "mine" ? "У вас пока нет постов." : "В студии пока нет постов.")}</p>}
      </div>
      <footer className="row wrap">
        <button className="btn" onClick={() => setPicker(null)}>Отмена</button>
        {(picker.stage !== "done" || picker.example) && <button className="btn primary" disabled={busy} onClick={() => save(picker, "done")}>{picker.example ? "Открепить пост" : "Завершить без поста"}</button>}
      </footer>
    </dialog>}
  </div>;
}
