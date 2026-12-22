import {partnerIds,backgroundFile,renderPost,postTitle} from "@gp/core";
import {capture} from "./capture.js";

const $=id=>document.getElementById(id);
const hub="https://gp-brand-hub.racatoo-anim.workers.dev";
const send=pluginMessage=>parent.postMessage({pluginMessage},"*");
const selected=id=>Array.from($(id).querySelectorAll(":checked"),el=>el.value);
let token="",brand,templates,assets,drafts,current,examples=false,ready,reply,revision=0;
function status(message,error=false){
  $("status").textContent=message;
  $("status").className=error?"error":"";
}
function logout(){
  revision++;
  token="";ready=current=brand=templates=assets=drafts=null;
  $("key").value="";
  $("list").replaceChildren();
  $("preview").width=1;
  $("library").hidden=$("logout").hidden=true;
  $("auth").hidden=false;
  status("");
}
async function request(path,optional=false){
  const res=await fetch(hub+path,{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store",redirect:"error"});
  if(res.status===401) throw Error("Ключ недействителен или истёк. Получите новый в студии.");
  if(optional && res.status===404) return null;
  if(!res.ok) throw Error("Не удалось загрузить "+path+" ("+res.status+")");
  return res;
}
const json=async path=>(await request(path)).json();
function createCanvas(width,height){
  const c=document.createElement("canvas");
  c.width=width;c.height=height;
  return c;
}
function png(c){
  const raw=atob(c.toDataURL("image/png").split(",")[1]);
  return Uint8Array.from(raw,ch=>ch.charCodeAt(0));
}
async function image(path){
  const data=await (await request(path)).blob();
  const url=URL.createObjectURL(data);
  try{
    const img=new Image();
    img.src=url;
    await img.decode();
    return img;
  }finally{URL.revokeObjectURL(url)}
}
async function svg(path){
  if(!path) return;
  const raw=await (await request(path,true))?.text();
  if(!raw || raw.length>1500000 || /<!DOCTYPE|<script|<image|<foreignObject|\bon\w+=|(?:href|url\()\s*=?\s*["']?(?!#)[a-z]+:/i.test(raw)) return;
  const doc=new DOMParser().parseFromString(raw,"image/svg+xml");
  if(doc.documentElement.localName==="svg") return raw;
}
async function connect(){
  $("logout").disabled=true;
  $("auth").querySelector("button.cta").disabled=true;
  $("library").disabled=true;
  status("Загружаю библиотеку…");
  try{
    const [b,t,a,d]=await Promise.all(["/api/brand","/api/templates?all=1","/api/assets","/api/drafts"].map(json));
    await Promise.all(b.tokens.fonts.display.files.map(async f=>{
      const bytes=await (await request("/files/brand/"+f.file)).arrayBuffer();
      const face=new FontFace(b.tokens.fonts.display.family,bytes,{weight:String(f.weight)});
      document.fonts.add(await face.load());
    }));
    brand=b;
    templates=new Map(t.map(v=>[v.id,v]));
    assets=Object.fromEntries(a.map(v=>[v.id,v]));
    drafts=d.filter(v=>templates.has(v.templateId)).map(v=>({...v,title:v.name||postTitle(templates.get(v.templateId),v.data)}));
    $("key").value="";
    $("auth").hidden=true;
    $("library").hidden=$("logout").hidden=false;
    list();
  }catch(e){logout();status(e.message,true)}
  finally{$("logout").disabled=false;$("auth").querySelector("button.cta").disabled=false;$("library").disabled=false}
}
async function prepare(draft){
  const {data,templateId}=draft, template=templates.get(templateId);
  const sources=new Map(),images={},logos={},decor=brand.decor?.items || [];
  const ids=new Set([...partnerIds(data),...(data.extras||[]).map(v=>v.assetId),
    ...Object.values(data.fields).map(v=>v?.assetId),data.backgroundAssetId]);
  if(template.solidBg && !template.noDecor && data.decorOn!==false)
    for(const it of decor) if(it.enabled!==false && data.decor?.[it.id]?.on!==false) ids.add(it.assetId);
  await Promise.all([...Array.from(ids).filter(Boolean).map(async id=>{
    const a=assets[id],base="/files/library/"+encodeURIComponent(id)+"/";
    const file=backgroundFile(a?.nativeTheme,id===data.backgroundAssetId && !data.autoBackground?undefined:data.bgColor??"dark");
    const vector=file==="alternate.webp"?"alternate.svg":a?.original==="original.svg"?"original.svg":null;
    const [img,xml]=await Promise.all([image(base+file),svg(vector && base+vector)]);
    images[id]=img;
    sources.set(img,{name:a?.name||id,svg:xml});
  }),...brand.logos.items.filter(v=>v.file).map(async l=>{
    const img=await image("/api/brand/logo/"+encodeURIComponent(l.id)+"/png");
    logos[l.id]=img;
    sources.set(img,{name:"GamePush · "+l.title,svg:await svg(l.file.endsWith(".svg")?"/files/brand/"+l.file:null)});
  })]);
  return {sources,input:{brand:brand.tokens,template,images,logos,assets,data,decor,scale:1,placeholders:false}};
}
function option(id,value,label,checked){
  const box=document.createElement("input"),row=document.createElement("label");
  box.type="checkbox";box.value=value;box.checked=checked;
  row.append(box,label);$(id).append(row);
  box.onchange=preview;
}
function formatById(id){return brand.formats.items.find(f=>f.id===id)}
function preview(){
  $("replace").textContent="Обновить фрейм";
  const canvas=$("preview"),format=formatById(selected("formats")[0]),lang=selected("langs")[0];
  canvas.width=1;
  $("insert").disabled=$("replace").disabled=!ready||!format||!lang;
  if($("insert").disabled) return;
  const scale=300/Math.max(format.width,format.height);
  canvas.width=Math.round(format.width*scale);canvas.height=Math.round(format.height*scale);
  renderPost(canvas.getContext("2d"),{createCanvas},{...ready.input,lang,format,scale});
}
async function choose(draft){
  const rev=++revision;
  current=draft;ready=null;
  for(const btn of $("list").children) btn.classList.toggle("active",btn.dataset.id===draft?.id);
  $("formats").replaceChildren();$("langs").replaceChildren();
  preview();
  if(!draft){status("Нет подходящих постов");return}
  const template=templates.get(draft.templateId);
  template.formats.map(formatById).filter(f=>f?.width&&f.height).forEach((f,i)=>option("formats",f.id,f.title,i===0));
  option("langs","ru",template.profileLogo?"Без текста":"RU",true);
  if(!template.profileLogo) option("langs","en","EN",false);
  status("Готовлю предпросмотр…");
  try{
    const state=await prepare(draft);
    if(rev!==revision)return;
    ready=state;preview();status("");
  }catch(e){if(rev===revision) status(e.message,true)}
}
function list(){
  const q=$("search").value.trim().toLowerCase();
  const rows=drafts.filter(d=>!!d.data.example===examples && (d.title+" "+templates.get(d.templateId).title).toLowerCase().includes(q));
  $("list").replaceChildren();
  for(const d of rows){
    const btn=document.createElement("button"),meta=document.createElement("small");
    btn.dataset.id=d.id;btn.textContent=btn.title=d.title;
    meta.textContent=templates.get(d.templateId).title+" · "+new Date(d.updatedAt).toLocaleDateString("ru-RU");
    btn.append(meta);btn.onclick=()=>choose(d);$("list").append(btn);
  }
  const next=rows.find(d=>d.id===current?.id)||rows[0];
  if(!next || next!==current || !ready) choose(next);
  else for(const b of $("list").children)b.classList.toggle("active",b.dataset.id===next.id);
}
window.onmessage=e=>{
  const msg=e.data?.pluginMessage;
  if(e.source===parent && msg && reply){reply(msg);reply=null}
};
async function insert(update){
  const jobs=selected("langs").flatMap(lang=>selected("formats").map(id=>({lang,format:formatById(id)})));
  if(!ready||!jobs.length)return;
  if(update && jobs.length!==1){status("Для обновления оставьте один формат и язык.",true);return}
  if(update && $("replace").textContent!=="Подтвердить"){
    $("replace").textContent="Подтвердить";
    status("Заменить слои выделенного фрейма? Предыдущая версия останется скрытой копией.");
    return;
  }
  $("replace").textContent="Обновить фрейм";
  $("library").disabled=$("logout").disabled=true;
  const warnings=new Set();
  try{
    for(const [i,{format,lang}] of jobs.entries()){
      status("Вставляю "+(i+1)+" из "+jobs.length+" · "+format.title);
      await new Promise(resolve=>setTimeout(resolve,20));
      const data=capture({...ready.input,format,lang},ready.sources,createCanvas,png,$("ref").checked);
      const result=await new Promise(resolve=>{
        reply=resolve;
        send({...data,update,id:JSON.stringify([current.id,format.id,lang]),
          name:current.title+" / "+format.title+(ready.input.template.profileLogo?"":" · "+lang.toUpperCase()),first:i===0,last:i===jobs.length-1});
      });
      if(result.error)throw Error(result.error);
      result.warnings.forEach(w=>warnings.add(w));
    }
    status("Готово. Фреймов — "+jobs.length+". "+Array.from(warnings).join(". "));
  }catch(e){status(e.message,true)}
  finally{$("library").disabled=$("logout").disabled=false}
}
$("open").onclick=()=>send({open:true});
$("auth").onsubmit=e=>{e.preventDefault();token=$("key").value.trim();connect()};
$("logout").onclick=logout;
$("refresh").onclick=connect;
$("search").oninput=list;
for(const k of ["drafts","examples"]) $(k).onclick=()=>{
  examples=k==="examples";
  $("drafts").classList.toggle("active",!examples);
  $("examples").classList.toggle("active",examples);
  list();
};
$("insert").onclick=()=>insert(false);
$("replace").onclick=()=>insert(true);
