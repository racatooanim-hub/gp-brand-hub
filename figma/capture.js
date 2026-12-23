import {renderPost} from "@gp/core";

const labels = {background:"Фон", back:"Подложка", front:"Декор", logo:"Логотип", stack:"Текст", object:"Объект", image:"Изображение", photo:"Фото", rect:"Фигура", card:"Карточка", badge:"Плашка"};
const identity = [1,0,0,1,0,0];
function matrix(ctx,x,y) {
  const {a,b,c,d,e,f}=ctx.getTransform();
  return [a,b,c,d,e+a*x+c*y,f+b*x+d*y];
}

export function capture(input, sources, createCanvas, png, reference=true) {
  const {width:w,height:h}=input.format;
  const canvas=createCanvas(w,h), ctx=canvas.getContext("2d");
  const scratch=createCanvas(w,h).getContext("2d"), masks=new WeakMap();
  const layers=[], saves=[];
  let blend,section="background", index=0, dirty=false, clipped=false, marker;
  function push(data) {
    layers.push({name:labels[section] || section,group:index,section:labels[section] || section,opacity:1,transform:identity,...data});
  }
  function flush() {
    if(!dirty) return;
    dirty=false;
    const pixels=scratch.getImageData(0,0,w,h);
    let l=w,t=h,r=-1,b=-1;
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      if(!pixels.data[(y*w+x)*4+3]) continue;
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=y;
    }
    if(r<0) return;
    const width=r-l+1,height=b-t+1;
    const tile=createCanvas(width,height);
    tile.getContext("2d").putImageData(pixels,-l,-t);
    push({bytes:png(tile),blend,width,height,transform:[1,0,0,1,l,t]});
    pixels.data.fill(0);
    scratch.putImageData(pixels,0,0);
  }
  const env={createCanvas,layerStart(kind){flush();section=kind;index++},
    photoMask(photo,mask,crop){
      const m=createCanvas(photo.width,photo.height);
      m.getContext("2d").drawImage(mask,crop.sx,crop.sy,crop.sw,crop.sh,0,0,m.width,m.height);
      masks.set(photo,{bytes:png(photo),mask:png(m),name:"Фото в рамке"});
    }};
  function image([img,...a]){
    const source=sources.get(img) || masks.get(img);
    if(clipped || ctx.globalCompositeOperation!=="source-over" || (!source && a.length===8)) return false;
    const [sx,sy,sw,sh,x,y,width=img.width,height=img.height]=a.length===8?a:[0,0,img.width,img.height,...a];
    if(!sw || !sh || width<=0 || height<=0) return false;
    flush();
    const scale=Math.min(1,4096/Math.max(img.width,img.height));
    const tile=createCanvas(Math.max(1,Math.round(img.width*scale)),Math.max(1,Math.round(img.height*scale)));
    tile.getContext("2d").drawImage(img,0,0,tile.width,tile.height);
    const kx=width/sw,ky=height/sh;
    push({width:img.width*kx,height:img.height*ky,transform:matrix(ctx,x-sx*kx,y-sy*ky),
      opacity:ctx.globalAlpha,bytes:source?.bytes || png(tile),mask:source?.mask,svg:source?.svg,
      name:source?.name || labels[section] || "Графика"});
    return true;
  }
  function text([str,x,y]){
    if(!str.trim()) return;
    flush();
    const m=ctx.measureText(str),size=parseFloat(ctx.font.match(/[\d.]+px/)[0]);
    const family=ctx.font.match(/["']([^"']+)["']/)?.[1] || "Roboto";
    const weight=/\bbold\b/i.test(ctx.font)?700:Number(ctx.font.match(/^(\d+) /)?.[1] || 400);
    const offset=ctx.textAlign==="center"?m.width/2:ctx.textAlign==="right"?m.width:0;
    const baseline=ctx.textBaseline==="middle"?size/2:ctx.textBaseline==="top"?0:
      (size+(m.fontBoundingBoxAscent ?? size*.93)-(m.fontBoundingBoxDescent ?? size*.24))/2;
    push({name:str,text:str,size,weight,family,spacing:parseFloat(ctx.letterSpacing)||0,
      transform:matrix(ctx,x-offset,y-baseline),color:ctx.fillStyle,opacity:ctx.globalAlpha});
  }
  function finishMarker(){
    const {paths,left,top,right,bottom}=marker;
    const width=right-left,height=bottom-top;
    push({name:"Маркер",transform:[1,0,0,1,left,top],width,height,
      svg:'<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="'+[left,top,width,height].join(" ")+'">'+paths.join("")+'</svg>'});
    marker=null;
  }
  const proxy=new Proxy(ctx,{
    set(target,k,v){target[k]=v;scratch[k]=v;return true},
    get(target,k){
      if(k==="beginMarker") return ()=>{flush();marker={paths:[],left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity}};
      if(k==="endMarker") return finishMarker;
      if(typeof target[k]!=="function") return target[k];
      return (...args)=>{
        const result=target[k](...args);
        if(k==="save") saves.push(clipped);
        if(k==="restore") clipped=saves.pop() || false;
        if(k==="clip") clipped=true;
        if(marker){
          if(k==="beginPath") marker.path="";
          if(k==="moveTo" || k==="lineTo"){
            const [,,,,x,y]=matrix(ctx,...args);
            marker.left=Math.min(x,marker.left);marker.top=Math.min(y,marker.top);
            marker.right=Math.max(x,marker.right);marker.bottom=Math.max(y,marker.bottom);
            marker.path+=(k==="moveTo"?"M":"L")+x+" "+y;
          }
          if(k==="fill") marker.paths.push('<path fill="'+ctx.fillStyle+'" opacity="'+ctx.globalAlpha+'" d="'+marker.path+'Z"/>');
          if(k==="save" || k==="restore") scratch[k]();
          return result;
        }
        if(k==="fillText"){text(args);return result}
        if(k==="drawImage" && image(args)) return result;
        if(k==="fillRect" && !clipped && typeof ctx.fillStyle==="string" && /^#[\da-f]{6}$/i.test(ctx.fillStyle) && ctx.globalCompositeOperation==="source-over"){
          flush();
          push({color:ctx.fillStyle,transform:matrix(ctx,args[0],args[1]),width:args[2],height:args[3],opacity:ctx.globalAlpha});
          return result;
        }
        if(["drawImage","fillRect","strokeRect","fill","stroke","putImageData","strokeText"].includes(k)){
          if(k==="drawImage") flush();
          const mode=({overlay:"OVERLAY",screen:"SCREEN",multiply:"MULTIPLY"})[ctx.globalCompositeOperation];
          if(dirty && blend!==mode) flush();
          blend=mode;
          dirty=true;
        }
        if(!/^(get|is|measure|create)/.test(k)) scratch[k](...args);
        if(k==="drawImage") flush();
        return result;
      };
    }
  });
  const result=renderPost(proxy,env,{...input,scale:1,placeholders:false});
  flush();
  if(reference) push({name:"Оригинал · сверка",bytes:png(canvas),width:w,height:h,hidden:true,group:-1});
  return {layers,width:w,height:h,issues:result.issues};
}
