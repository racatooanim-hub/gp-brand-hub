import { useMemo, useState } from "react";
import { postTitle, type PipelineTask } from "@gp/core";
import { api, fetchAllTemplates, fetchDrafts } from "../api";
import { useBrand } from "../context";
import { useLive } from "../live";
import { useToast } from "../toast";
import { logoUrls, useFontsReady, useImageMap } from "../studio/browser";
import { PostThumb, useThumbAssets } from "../studio/PostThumb";
import "./pipeline.css";

const stages = [
  ["new", "Заявка", "Добавьте текст поста и пожелания к иллюстрации."],
  ["ready", "Сборка", "Когда картинка есть в ассетах, любой участник может собрать пост в студии."],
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
  async function save(task?: PipelineTask, stage?: PipelineTask["stage"], example?: string) {
    if (busy) return;
    setBusy(true);
    try {
      await api("/api/pipeline" + (task ? "/" + task.id : ""), {
        method: task ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(task ? { revision: task.revision, stage, example } : { text }),
      });
      if (!task) setText("");
      setPicker(null);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally { tasks.reload(); setBusy(false); }
  }
  return <div className="page pipeline">
    <div className="page-head"><h1>Пайплан</h1></div>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <label htmlFor="request-text">Новая заявка</label>
      <textarea id="request-text" rows={3} maxLength={5000} required disabled={busy} value={text}
        placeholder="Текст поста, формат и какая картинка нужна" onChange={e => setText(e.target.value)} />
      <div className="row wrap"><span className="muted">Если подходящей картинки нет, подготовьте её и загрузите в <a href="#/assets">ассеты</a>.</span>
        <button className="btn primary" disabled={!text.trim() || busy}>Добавить заявку</button></div>
    </form>
    {tasks.error && <p role="alert">{tasks.error}</p>}
    <div className="pipeline-columns">{stages.map(([id, name, hint], i) => {
      const group = tasks.data?.filter(t => t.stage === id);
      return <section key={id}><h2><small>0{i + 1}</small> {name} <span>{group?.length ?? 0}</span></h2>
        <p className="muted">{hint}</p>
        {group?.map(task => <article key={task.id}>
          <small className="muted">{new Date(task.created).toLocaleString("ru-RU", {day:"numeric", month:"long", hour:"2-digit", minute:"2-digit"})}</small>
          <p>{task.text}</p>
          {task.example && <a className="pipeline-sample" href={"#/studio/" + task.example}>{sample(task.example)}</a>}
          <div className="row wrap">
            {id === "new" && <><a className="btn" href="#/assets">Ассеты</a>
              <button className="btn" disabled={busy} onClick={() => save(task, "ready")}>Картинка готова</button></>}
            {id === "ready" && <a className="btn" href="#/studio">Собрать пост</a>}
            {id !== "done" && <button className="btn primary" disabled={busy} onClick={() => { drafts.reload(); setPicker(task); }}>Завершить</button>}
            {id === "done" && <button className="btn" disabled={busy} onClick={() => { drafts.reload(); setPicker(task); }}>{task.example ? "Изменить образец" : "Прикрепить образец"}</button>}
            {id !== "new" && <button className="btn" disabled={busy} onClick={() => save(task, id === "done" ? "ready" : "new")}>{id === "done" ? "Вернуть в работу" : "К заявкам"}</button>}
          </div>
        </article>)}
        {!group?.length && <div className="pipeline-empty">{tasks.data ? "Задач пока нет" : "Загрузка…"}</div>}
      </section>;
    })}</div>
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
