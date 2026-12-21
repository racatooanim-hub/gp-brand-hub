import { TaskLink } from "../studio/TaskBrief";
import { useEffect, useMemo, useRef, useState } from "react";
import { postTitle, type PipelineTask } from "@gp/core";
import { api, fetchAllTemplates, fetchDrafts } from "../api";
import { useBrand } from "../context";
import { useLive } from "../live";
import { useToast } from "../toast";
import { logoUrls, useFontsReady, useImageMap } from "../studio/browser";
import { PostThumb, useThumbAssets } from "../studio/PostThumb";
import "./pipeline.css";

const stages = [
  ["new", "Заявка", "Прикрепите фото или подготовьте картинку и загрузите её в ассеты."],
  ["ready", "Сборка", "Любой участник может собрать пост в студии в выбранных форматах."],
  ["done", "Готово", "При завершении можно прикрепить готовый пост из образцов."],
] as const;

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
  const [picker, setPicker] = useState<PipelineTask | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const examples = drafts.data?.filter(d => d.data.example);
  const sample = (id: string) => {
    const draft = drafts.data?.find(d => d.id === id);
    const template = templates.data?.find(t => t.id === draft?.templateId);
    if (!draft || !template) return drafts.data && templates.data ? "Образец недоступен" : "Загрузка…";
    return <><PostThumb assets={assets} template={template} data={draft.data} logos={logos} ready={ready} size={86} />
      <span><strong>{template.title}</strong><br />{draft.name || postTitle(template, draft.data)}</span></>;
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
      }
      setPicker(null);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally { tasks.reload(); setBusy(false); }
  }
  return <div className="page pipeline">
    <div className="page-head"><h1>Задачи</h1></div>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <label htmlFor="request-text">Новая заявка</label>
      <textarea id="request-text" rows={3} maxLength={5000} required disabled={busy} value={text}
        placeholder="Текст поста и пожелания к картинке" onChange={e => setText(e.target.value)} />
      <label htmlFor="task-template">Вид поста</label>
      <select id="task-template" className="task-choice" value={templateId} disabled={busy} onChange={e => {
        const id = e.target.value;
        const template = available.find(t => t.id === id);
        setTemplateId(id);
        if (template) setFormats(list => list.filter(f => template.formats.includes(f)));
      }}>
        <option value="">Выбрать позже</option>
        {available.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
      </select>
      <fieldset disabled={busy}>
        <legend>Нужные форматы <small className="muted">Можно выбрать несколько</small></legend>
        <div className="row wrap">{choices.map(f => {
          const selected = formats.includes(f.id);
          return <button key={f.id} type="button" className={selected ? "chip on" : "chip"}
            aria-pressed={selected} onClick={() => setFormats(list => selected ? list.filter(id => id !== f.id) : [...list, f.id])}>
            {f.title} <small>{f.width}×{f.height}</small>
          </button>;
        })}</div>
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
      <div className="row wrap">
        <div className="pipeline-upload">
          {preview && <img src={preview} alt="Вложение" />}
          <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>{image ? "Заменить" : "Прикрепить картинку"}</button>
          {image ? <button className="btn" type="button" disabled={busy} onClick={() => setImage(null)}>Убрать</button> : <small className="muted">JPG, PNG, WebP до 12 МБ</small>}
        </div>
        <button className="btn primary" disabled={!text.trim() || busy}>Добавить заявку</button></div>
    </form>
    {tasks.error && <p role="alert">{tasks.error}</p>}
    <div className="pipeline-columns">{stages.map(([id, name, hint], i) => {
      const group = tasks.data?.filter(t => t.stage === id);
      return <section key={id}><h2><small>0{i + 1}</small> {name} <span>{group?.length ?? 0}</span></h2>
        <p className="muted">{hint}</p>
        {group?.map(task => <article key={task.id}>
          <small className="muted">{new Date(task.created).toLocaleString("ru-RU", {day:"numeric", month:"long", hour:"2-digit", minute:"2-digit"})}</small>
          {task.templateId && <div className="task-kind">{templates.data?.find(t => t.id === task.templateId)?.title ?? task.templateId}</div>}
          {!!task.formats?.length && <div className="pipeline-tags">{task.formats.map(id => {
            const format = brand.formats.items.find(f => f.id === id);
            return <span key={id}>{format ? format.title + " " + format.width + "×" + format.height : id}</span>;
          })}</div>}
          <p>{task.text}</p>
          {task.attachment && <div className="pipeline-file">
            <a href={"/api/pipeline/"+task.id+"/image"} target="_blank" rel="noopener noreferrer">
              <img src={"/api/pipeline/"+task.id+"/image"} alt={task.attachment.name} loading="lazy" />
            </a>
            <a download={task.attachment.name} href={"/api/pipeline/"+task.id+"/image"}>Скачать картинку</a>
          </div>}
          {task.example && <a className="pipeline-sample" href={"#/studio/" + task.example}>{sample(task.example)}</a>}
          <div className="row wrap">
            {id === "new" && <><a className="btn" href="#/assets">Ассеты</a>
              <button className="btn" disabled={busy} onClick={() => save(task, "ready")}>Картинка готова</button></>}
            <TaskLink task={task} templates={available} reload={tasks.reload} exists={!!drafts.data?.some(d=>d.id==="task_"+task.id)} />
            {id !== "done" && <button className="btn primary" disabled={busy} onClick={() => { drafts.reload(); setPicker(task); }}>Завершить</button>}
            {id === "done" && <button className="btn" disabled={busy} onClick={() => { drafts.reload(); setPicker(task); }}>{task.example ? "Изменить образец" : "Прикрепить образец"}</button>}
            {id !== "new" && <button className="btn" disabled={busy} onClick={() => save(task, id === "done" ? "ready" : "new")}>{id === "done" ? "Вернуть в работу" : "К заявкам"}</button>}
            <button className="btn ghost danger" disabled={busy} onClick={() => setDeleting(task)}>Удалить</button>
          </div>
        </article>)}
        {!group?.length && <div className="pipeline-empty">{tasks.data ? "Задач пока нет" : "Загрузка…"}</div>}
      </section>;
    })}</div>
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
      <h2>{picker.stage === "done" ? "Образец поста" : "Завершить задачу"}</h2>
      <p>Выберите готовый пост из образцов студии.</p>
      <div>{examples?.map(d => <button key={d.id} className="pipeline-sample" disabled={busy} onClick={() => save(picker, "done", d.id)}>{sample(d.id)}</button>)}
        {!examples?.length && <p>{drafts.error || (examples ? "В студии пока нет образцов." : "Загрузка…")}</p>}
      </div>
      <footer className="row wrap">
        <button className="btn" onClick={() => setPicker(null)}>Отмена</button>
        {(picker.stage !== "done" || picker.example) && <button className="btn primary" disabled={busy} onClick={() => save(picker, "done")}>{picker.example ? "Убрать образец" : "Завершить без образца"}</button>}
      </footer>
    </dialog>}
  </div>;
}
