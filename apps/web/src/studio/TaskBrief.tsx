import { useState } from "react";
import type { PipelineTask, Template } from "@gp/core";
import { api } from "../api";
import { useBrand } from "../context";
import { useToast } from "../toast";

export function useOpenInStudio(task: PipelineTask, reload: () => void) {
  const toast = useToast();
  const [busy,setBusy] = useState(false);
  async function open(templateId?: string) {
    setBusy(true);
    try {
      if (templateId) {
        await api("/api/pipeline/"+task.id, {
          method:"PUT", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({revision:task.revision,stage:task.stage,example:task.example,templateId}),
        });
        reload();
      }
      const draft = await api<{id:string}>("/api/pipeline/"+task.id+"/draft",{method:"POST"});
      location.hash = "#/studio/"+draft.id;
    } catch (e) {
      toast((e as Error).message,"error");
      reload();
    } finally { setBusy(false); }
  }
  return {busy, open};
}

export function TaskLink({task, templates, reload, exists, className = "btn"}:{
  task:PipelineTask; templates:Template[]; reload:()=>void; exists:boolean; className?: string;
}) {
  const {busy, open} = useOpenInStudio(task, reload);
  const selected = templates.find(t => t.id === task.templateId);
  if (exists) return <a className={className} href={"#/studio/task_"+task.id}>Открыть в студии</a>;
  if (!selected) return <select className="task-choice" aria-label="Вид поста для студии" value="" disabled={busy || !templates.length}
    onChange={e => void open(e.target.value)}>
    <option value="" disabled>Выбрать вид и открыть в студии</option>
    {templates.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
  </select>;
  return <button className={className} disabled={busy} onClick={() => void open()}>Открыть в студии</button>;
}

export function TaskBrief({task,templates}:{task: PipelineTask; templates:Template[]}) {
  const brand = useBrand();
  const [expanded,setExpanded] = useState(false);
  const template = templates.find(t => t.id === task.templateId);
  const image = "/api/pipeline/"+task.id+"/image";
  return <div className="task-brief">
    {task.attachment && <a href={image} target="_blank" rel="noopener noreferrer"><img src={image} alt={task.attachment.name}/></a>}
    <div>
      <a href="#/pipeline">Задачи</a>
      {template && <strong> · {template.title}</strong>}
      {task.formats?.map(id => <span key={id}> · {brand.formats.items.find(f=>f.id===id)?.title ?? id}</span>)}
      <p className={expanded?"expanded":""}>{task.text}</p>
    </div>
    {(task.text.length>75 || task.text.includes("\n")) && <button className="chip" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?"Свернуть":"Весь текст"}</button>}
  </div>;
}
