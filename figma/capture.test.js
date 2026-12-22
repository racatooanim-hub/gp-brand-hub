import {it,expect} from "vitest";
import {createCanvas,GlobalFonts,loadImage} from "@napi-rs/canvas";
import {defaultPostData,renderPost} from "@gp/core";
import fs from "node:fs";
import {capture} from "./capture.js";

const read=p=>JSON.parse(fs.readFileSync(p,"utf8"));
const brand=read("brand/brand.json"),formats=read("formats/formats.json").items;
const png=canvas=>canvas.toBuffer("image/png");
for(const f of brand.fonts.display.files) GlobalFonts.registerFromPath("brand/"+f.file,brand.fonts.display.family);

it("сохраняет строки, маркер, даты, вектор фона и отдельный оригинал",async()=>{
  const template=read("templates/service-notice.json"),id="hnw-bg-17",dir="library/assets/"+id+"/";
  const bg=await loadImage(dir+"image.webp"),logo=await loadImage("brand/logos/primary.png");
  const sources=new Map([[bg,{name:"Фон",svg:fs.readFileSync(dir+"original.svg","utf8")}],[logo,{name:"GP"}]]);
  const data={...defaultPostData(template),backgroundAssetId:id,bgColor:"dark",highlightStyles:{title:"marker"},
    fields:{title:{ru:"Модерация на *каникулах*",en:"Moderation on *holiday*"}},
    dates:{mode:"range",items:[{day:"31",month:12},{day:"10",month:1}]}};
  for(const format of formats.filter(f=>template.formats.includes(f.id))) for(const lang of ["ru","en"]){
    const input={brand,format,template,data,lang,images:{[id]:bg},logos:{primary:logo,onDark:logo},assets:{[id]:read(dir+"meta.json")},scale:1,placeholders:false};
    const {layers}=capture(input,sources,createCanvas,png);
    expect(layers.some(l=>l.name==="Фон" && l.svg)).toBe(true);
    expect(layers.some(l=>l.name==="Маркер" && l.svg.includes("<path"))).toBe(true);
    expect(layers.some(l=>l.text==="31")).toBe(true);
    expect(layers.some(l=>l.text==="10")).toBe(true);
    expect(layers.some(l=>l.text?.match(/декабр|dec/i))).toBe(true);
    expect(layers.some(l=>l.name==="GP")).toBe(true);
    expect(layers.every(l=>l.transform.every(Number.isFinite))).toBe(true);
    const original=createCanvas(format.width,format.height);
    renderPost(original.getContext("2d"),{createCanvas},input);
    expect(layers.at(-1).hidden).toBe(true);
    expect(png(original).equals(layers.at(-1).bytes)).toBe(true);
  }
},30000);

it("передаёт маску и фотографию отдельно от рамки",()=>{
  const frame=createCanvas(400,400),photo=createCanvas(100,100);
  const c=frame.getContext("2d");
  c.fillStyle="#999999"; c.fillRect(0,0,400,400);
  c.fillStyle="#F513F3"; c.fillRect(40,40,320,320);
  photo.getContext("2d").fillRect(0,0,100,100);
  const template={id:"test",solidBg:true,fields:[{id:"frame",type:"asset"},{id:"photo",type:"photo"}],
    formats:["sq"],visual:{background:{category:""}},layouts:{sq:{elements:[{type:"object",field:"frame",photoField:"photo",box:{x:.1,y:.1,w:.8,h:.8}}]}}};
  const data={...defaultPostData(template),fields:{frame:{assetId:"frame"},photo:{assetId:"photo"}}};
  const {layers}=capture({brand,template,data,format:{id:"sq",width:400,height:400},lang:"ru",images:{frame,photo},logos:{},assets:{}},new Map(),createCanvas,png,false);
  const i=layers.findIndex(l=>l.mask);
  expect(i).toBeGreaterThan(-1);
  expect(layers[i].bytes.equals(layers[i].mask)).toBe(false);
  expect(layers[i+1].bytes).toBeDefined();
  expect(layers.some(l=>l.hidden)).toBe(false);
});
