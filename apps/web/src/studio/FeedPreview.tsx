import { useEffect, useMemo, useRef, useState } from "react";
import type {FormatItem} from "@gp/core";
import { canvasBlob, downloadBlob, drawPost, useDecorVersion, type DrawArgs } from "./browser";
import { Seg } from "../components/ui";
import { paintFeed, type Network } from "./feedCanvas";

export function FeedPreview({args,formats,ready,close}:{args:DrawArgs;formats:FormatItem[];ready:boolean;close:()=>void}) {
  const profile=args.template.profileLogo;
  const [network,setNetwork]=useState<Network>(profile && ["avatar","vk-banner"].includes(args.format.id) ? "community" : "vk");
  const [formatId,setFormatId]=useState(args.format.id);
  const [caption,setCaption]=useState("");
  const [fit,setFit]=useState(true);
  const ref=useRef<HTMLCanvasElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const version=useDecorVersion();
  const format=formats.find(f=>f.id===formatId)??args.format;
  const art=useMemo(()=>{
    if(!ready)return null;
    const render=(f:FormatItem)=>{
      const canvas=document.createElement("canvas");
      drawPost(canvas,{...args,format:f});
      return canvas;
    };
    const avatar=profile && formats.find(f=>f.id==="avatar");
    const cover=profile && formats.find(f=>f.id==="vk-banner");
    const post=render(format);
    return {post,logo:args.logos.primary,
      avatar:avatar ? (avatar.id===format.id ? post : render(avatar)) : undefined,
      cover:cover ? (cover.id===format.id ? post : render(cover)) : undefined};
  },[args,format,formats,ready,version,profile]);
  const community=network==="community";
  useEffect(()=>{ if(art && ref.current) paintFeed(ref.current,network,art,caption); },[art,network,caption]);
  useEffect(()=>{scroll.current?.scrollTo(0,0);},[network,formatId,fit]);
  const options:[Network,string][]=[["vk","Лента ВК"],["tg","Telegram"]];
  if(profile)options.unshift(["community","Сообщество ВК"]);
  return <dialog className="feed-dialog" aria-label="Предпросмотр в соцсетях" onCancel={close} ref={el=>{ if(el&&!el.open)el.showModal(); }}>
    <div className="row wrap" style={{justifyContent:"space-between"}}>
      <strong>Предпросмотр в соцсетях</strong>
      <button className="btn" onClick={close}>Закрыть</button>
    </div>
    <Seg value={network} options={options} onChange={setNetwork}/>
    <div className="row wrap">
      {community ? <span>Обложка ВК и аватар</span> : <>
        <select value={format.id} aria-label="Формат публикации" onChange={e=>setFormatId(e.target.value)}>
          {formats.map(f=><option key={f.id} value={f.id}>{f.title} · {f.width}×{f.height}</option>)}
        </select>
        <input style={{flex:"1 1 200px",minWidth:0}} aria-label="Подпись к посту" placeholder="Подпись к посту (только для превью)" maxLength={500} value={caption} onChange={e=>setCaption(e.target.value)}/>
      </>}
      <button className="chip" style={{marginLeft:"auto"}} onClick={()=>setFit(!fit)}>{fit?"По ширине":"Целиком"}</button>
    </div>
    <div ref={scroll} style={{overflow:"auto",maxHeight:"60vh",borderRadius:12}}>
      {!art && <span>Загрузка макета…</span>}
      <canvas hidden={!art} ref={ref} style={{width:fit?"auto":"100%",height:"auto",maxHeight:fit?"58vh":undefined,maxWidth:"100%",display:art?"block":"none",margin:"auto",borderRadius:10}} aria-label="Макет соцсети"/>
    </div>
    <div className="row wrap" style={{justifyContent:"space-between"}}>
      <small className="muted">Пример оформления. В соцсети ничего не отправляется.</small>
      <button className="btn primary" disabled={!art} onClick={async()=>downloadBlob(await canvasBlob(ref.current!,"image/png"),network+"-"+(community?"profile":format.id)+"-"+args.lang+".png")}>Скачать макет PNG</button>
    </div>
  </dialog>;
}
