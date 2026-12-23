import {createFigmaConverter} from "@figit/dom-to-figma";
import {composeClipboardHtml,encodeFigmaData} from "@figit/fig-kiwi";
import {capture, type Layer} from "../../../../figma/capture";
import {brandFileUrl} from "../api";
import {canvasBlob, env, sceneForPost, type DrawArgs} from "./browser";

function snapshot(source: HTMLCanvasElement) {
  const copy = env.createCanvas(source.width, source.height);
  copy.getContext("2d").drawImage(source,0,0);
  return copy;
}

async function makeElement(l: Layer, urls: string[]) {
  let el: HTMLElement | SVGSVGElement;
  if (l.text) {
    el = document.createElement("span");
    el.textContent = l.text;
  } else if (l.svg) {
    const svg = new DOMParser().parseFromString(l.svg,"image/svg+xml").documentElement;
    if (!(svg instanceof SVGSVGElement)) throw Error("Не удалось собрать маркер");
    el = document.importNode(svg,true);
  } else if (l.bytes) {
    if (l.mask) {
      const c = l.bytes.getContext("2d")!;
      c.globalCompositeOperation = "destination-in";
      c.drawImage(l.mask,0,0);
    }
    const url = URL.createObjectURL(await canvasBlob(l.bytes,"image/png"));
    urls.push(url);
    const img = new Image();
    img.src = url;
    await img.decode();
    el = img;
  } else el = document.createElement("div");
  const [,,,,x,y] = l.transform;
  el.style.cssText = "all:initial;position:absolute;display:block;max-width:none;box-sizing:border-box;";
  Object.assign(el.style,{left:x+"px",top:y+"px",opacity:String(l.opacity)});
  if (l.text) {
    Object.assign(el.style,{fontFamily:l.family,fontWeight:String(l.weight),fontSize:l.size+"px",
      lineHeight:l.size+"px",letterSpacing:l.spacing+"px",color:l.color,whiteSpace:"pre",width:"max-content"});
  } else {
    Object.assign(el.style,{width:l.width+"px",height:l.height+"px",backgroundColor:l.color || "transparent"});
  }
  return el;
}

export async function figmaHtml(args: DrawArgs, title: string) {
  const scene = sceneForPost({...args,scale:1,placeholders:false});
  const sources = new Map<unknown,{name:string}>();
  for (const [id,img] of Object.entries(scene.images)) {
    if (img) sources.set(img,{name:args.assets[id]?.name || id});
  }
  for (const img of Object.values(args.logos)) if (img) sources.set(img,{name:"GamePush"});
  const {layers,width,height} = capture(scene,sources,env.createCanvas,snapshot,false);
  const root = document.createElement("div");
  root.style.cssText = "all:initial;display:block;position:fixed;left:-50000px;top:0;overflow:hidden;pointer-events:none;";
  root.style.width = width+"px";
  root.style.height = height+"px";
  root.setAttribute("aria-hidden","true");
  const urls: string[] = [];
  try {
    for (const layer of layers) root.append(await makeElement(layer,urls));
    document.body.append(root);
    const converter = createFigmaConverter({
      layout:"absolute", trace:true,
      async fontLoader({family,weight}) {
        const font = Object.values(args.brand.fonts).find(f=>f.family===family) || args.brand.fonts.display;
        const files = font.files || args.brand.fonts.display.files;
        if (!files?.length) throw Error("Нет файла шрифта "+family);
        const file = files.reduce((a,b)=>Math.abs(b.weight-weight)<=Math.abs(a.weight-weight)?b:a);
        const res = await fetch(brandFileUrl(file.file));
        if (!res.ok) throw Error("Не удалось загрузить "+family);
        return {bytes:await res.arrayBuffer(),resolvedWeight:file.weight,resolvedFamily:font.family};
      }
    });
    const result = await converter.convert({element:root,width,height,name:title});
    const nodes = result.document.nodeChanges;
    const paths = new Map(result.trace?.entries.map(t=>[t.guid.localID,t.domPath]));
    const wrapper = nodes.find(n=>paths.get(n.guid.localID)===":scope");
    const parent = wrapper?.parentIndex?.guid;
    if (!wrapper || !parent) throw Error("Не удалось собрать фрейм");
    nodes.splice(nodes.indexOf(wrapper),1);
    const found = new Set<number>();
    for (const node of nodes) {
      const path = paths.get(node.guid.localID);
      if (node.parentIndex?.guid.localID === wrapper.guid.localID) node.parentIndex.guid = parent;
      const match = path?.match(/^:scope > [^:]+:nth-child\((\d+)\)$/);
      if (!match) continue;
      const i = Number(match[1])-1, layer = layers[i];
      if (!layer) continue;
      const [m00,m10,m01,m11,m02,m12] = layer.transform;
      node.name = layer.name;
      node.transform = {m00,m10,m01,m11,m02,m12};
      if (layer.blend) node.blendMode = layer.blend;
      found.add(i);
    }
    if (found.size !== layers.length || nodes.filter(n=>n.type==="TEXT").length < layers.filter(l=>l.text).length)
      throw Error("Перенеслись не все слои. Попробуйте другой формат.");
    return composeClipboardHtml(encodeFigmaData(result.document).base64);
  } finally {
    root.remove();
    urls.forEach(url=>URL.revokeObjectURL(url));
  }
}
