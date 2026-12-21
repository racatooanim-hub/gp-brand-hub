import { useEffect, useRef, useState } from "react";
import { canvasBlob, downloadBlob, drawPost, useDecorVersion, type DrawArgs } from "./browser";
import { Seg } from "../components/ui";

function paint(canvas: HTMLCanvasElement, args: DrawArgs, vk: boolean) {
  const post = document.createElement("canvas");
  drawPost(post, args);
  const x = vk ? 22 : 14, w = vk ? 376 : 348;
  const h = Math.round(w * post.height / post.width);
  const y = vk ? 125 : 94;
  const H = y + h + (vk ? 68 : 86);
  canvas.width = 840;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(2, 2);
  function box(x:number,y:number,w:number,h:number,r:number,color:string) {
    ctx.beginPath(); ctx.roundRect(x,y,w,h,r); ctx.fillStyle=color; ctx.fill();
  }
  function text(s:string,x:number,y:number,size:number,color:string,bold=false) {
    ctx.fillStyle=color; ctx.font=(bold?"bold ":"")+size+"px Arial"; ctx.fillText(s,x,y);
  }
  function line(path:string, x:number,y:number,color:string) {
    ctx.save(); ctx.translate(x,y); ctx.strokeStyle=color; ctx.lineWidth=1.8;
    ctx.lineJoin="round"; ctx.lineCap="round"; ctx.stroke(new Path2D(path)); ctx.restore();
  }
  const grey="#788595", blue=vk?"#0077ff":"#289dd9";
  if (vk) box(0,0,420,H,0,"#edeef0");
  else {
    const g=ctx.createLinearGradient(0,0,420,H);
    g.addColorStop(0,"#9eceb1"); g.addColorStop(0.55,"#e1e9b5"); g.addColorStop(1,"#add8bb");
    ctx.fillStyle=g;ctx.fillRect(0,0,420,H);
    for(let i=0;i<420;i+=54) for(let j=0;j<H;j+=68)
      line("M0 10L20 0L13 20L9 12L0 10L15 5L9 12",i+(j%136?21:0),j,"#538d681e");
  }
  box(0,0,420,58,0,"#fff");
  const share="M2 18Q3 6 13 6V1L23 10L13 19V14Q6 13 2 18Z";
  if(vk) {
    box(16,13,32,32,10,blue); text("VK",20,35,17,"white",true);
    text("Новости",60,36,21,"#16181b",true);
    line("M16 9A7 7 0 1 1 2 9A7 7 0 1 1 16 9M14 14L21 21",379,17,blue);
    box(8,66,404,H-74,16,"white");
  } else {
    line("M12 1L2 11L12 21M2 11H23",14,18,blue);
    box(10,69,w+8,H-82,15,"white");
    text("GamePush",x+8,87,14,blue,true);
  }
  const ax=vk?22:49, ay=vk?77:9;
  box(ax,ay,40,40,20,"#151914");
  const logo=args.logos.primary;
  if(logo) {
    const k=Math.min(28/logo.width,24/logo.height);
    ctx.drawImage(logo,ax+20-logo.width*k/2,ay+20-logo.height*k/2,logo.width*k,logo.height*k);
  } else text("GP",ax+8,ay+26,16,"#1fdb01",true);
  text("GamePush",ax+50,ay+17,16,vk?"#2a5885":"#15212b",true);
  text(vk?"только что":"канал",ax+50,ay+34,13,grey);
  for(let i=0;i<3;i++) box(378+(vk?i*7:9),ay+ (vk?18:10+i*7),4,4,2,grey);
  ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,h,10);ctx.clip();
  ctx.imageSmoothingQuality="high";ctx.drawImage(post,x,y,w,h);ctx.restore();
  const by=y+h+12;
  if(vk) {
    for(let i=0;i<3;i++) box(x+i*57,by,49,32,16,"#f0f2f5");
    line("M11 20L3 12C-4 4 6 -2 11 5C16 -2 26 4 19 12Z",x+14,by+5,grey);
    line("M2 3H21V16H10L4 21V16H2Z",x+70,by+5,grey);
    line(share,x+127,by+6,grey);
  } else {
    text("сейчас",x+w-52,by+4,12,grey);
    box(x+8,by+15,w-16,1,0,"#e6ebef");
    text("Оставить комментарий",x+10,by+39,14,blue,true);
    line("M1 1L7 7L1 13",x+w-20,by+27,blue);
    box(373,by-33,37,37,19,"#355c5077");line(share,379,by-25,"#fff");
  }
}

export function FeedPreview({args,ready,close}:{args:DrawArgs;ready:boolean;close:()=>void}) {
  const [network,setNetwork]=useState<"vk"|"tg">("vk");
  const ref=useRef<HTMLCanvasElement>(null);
  const version=useDecorVersion();
  useEffect(()=>{ if(ready && ref.current) paint(ref.current,args,network==="vk"); },[args,network,ready,version]);
  return <dialog className="feed-dialog" aria-label="Пост в ленте" onCancel={close} ref={el=>{ if(el&&!el.open)el.showModal(); }}>
    <div className="row wrap" style={{justifyContent:"space-between"}}>
      <strong>{args.format.title} · {args.lang.toUpperCase()}</strong>
      <button className="btn" onClick={close}>Закрыть</button>
    </div>
    <Seg value={network} options={[["vk","ВКонтакте"],["tg","Telegram"]]} onChange={setNetwork}/>
    <div style={{overflow:"auto",maxHeight:"60vh"}}>
      <canvas ref={ref} style={{width:"auto",height:"auto",maxHeight:"60vh",maxWidth:"100%",display:"block",margin:"auto",borderRadius:14}} aria-label="Макет ленты"/>
    </div>
    <button className="btn primary" disabled={!ready} onClick={async()=>downloadBlob(await canvasBlob(ref.current!,"image/png"),network+"-"+args.format.id+"-"+args.lang+".png")}>Скачать макет PNG</button>
  </dialog>;
}
