import fs from "node:fs/promises";
import { renderVector } from "./vector-assets.mjs";

const green = "#1FDB01", ice = "#A7C9D1", mint = "#C7F5BF", pine = "#099C38";
const path = (d,fill=green) => `<path d="${d}" fill="${fill}"/>`;
const dot = (cx,cy,r,fill) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
const bar = (x,y,w,h,fill,rx=h/2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
const line = (d,color,width) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const group = (transform,body) => `<g transform="${transform}">${body}</g>`;
const spark = path("M0 -40Q6 -6 40 0Q6 6 0 40Q-6 6 -40 0Q-6 -6 0 -40Z");
const frost = "#9DCBD7";
const six = arm => Array.from({length:6}, (_, i) => group("rotate(" + 60*i + ")", arm)).join("");
const flake = six(line("M0 0V-94M-26 -66L0 -41L26 -66M-15 -84L0 -70L15 -84",frost,10));
const rosette = six(line("M0 0V-29L-16 -57L0 -94L16 -57L0 -29", "#99EAB5",10));
// Enlarge each motif 2× (1.5× placement × 4/3 artwork), keeping the two main accents on G and P.
const scatter = [[147,114,0.65,10],[290,126,0.38,0],[432,116,0.81,15],[486,257,0.42,0],[222,272,0.67,22],[360,256,0.29,0]]
  .map(([x,y,k,a],i) => group("translate("+x+" "+y+") scale("+(k*4/3)+") rotate("+a+")",i%2 ? rosette : flake)).join("")
  + [[235,88],[109,223],[310,202],[398,302]].map(([x,y])=>dot(x,y,7,frost)).join("");
const items = [
  ["Шапка с помпоном",150,133,1.24,-0.063,-0.114,
    group("rotate(-12 75 110)", dot(77,19,18,ice)
      +path("M13 95Q16 32 76 29Q134 30 137 95Z")
      +path("M13 95Q16 32 76 29Q43 40 43 95Z",pine)
      +bar(4,86,142,32,mint,13))],
  ["Подвесной шар",90,162,1.19,0.523,0.938,
    line("M45 3V70","#92A79B",6)+bar(30,60,30,22,pine,6)
      +dot(45,117,45,green)
      +path("M4 136L80 89A45 45 0 0 1 88 104L15 150A45 45 0 0 1 4 136Z",mint)],
  ["Подарочный бант",214,106,0.85,0.394,-0.065,
    path("M106 53L64 94L90 91L95 106L111 64L136 99L142 84L163 84L111 48Z",pine)
      +line("M107 53C68 -24 9 10 9 39C9 72 59 65 107 53C151 63 205 71 205 36C205 3 145 -20 107 53Z",green,17)
      +bar(90,31,34,41,green,12)],
  ["Кристалл",160,174,1.03,0.722,-0.026,
    Array.from({length:6},(_,i)=>group("rotate("+60*i+" 80 87)",line("M80 87V7M53 24L80 48L107 24",green,14))).join("")],
  ["Сосульки",197,89,0.86,-0.065,1.062,
    path("M0 9Q0 0 11 0H186Q197 0 197 9C197 22 183 15 180 29L177 43Q173 54 169 43L165 28C162 16 151 16 147 30L140 62Q136 73 132 62L125 29C122 17 111 16 108 30L97 84Q93 94 89 84L78 31C75 17 60 17 57 30L51 48Q47 59 43 48L38 30C34 15 0 26 0 9Z", "#C6E9F0")
    +path("M93 89L96 26Q103 19 118 20Q110 21 108 30L97 84Q96 88 93 89M136 67L138 29Q141 22 154 20Q149 22 147 30L140 62Q138 67 136 67M47 53L49 28Q53 20 65 20Q59 21 57 30L51 48Q49 53 47 53", "#80B4C8")
    +path("M0 9Q0 0 11 0H186Q197 0 197 9C176 18 153 6 127 13S73 9 50 14S9 20 0 9Z", "#F6FFFF")],
  ["Комета",262,82,1.13,0.315,-0.139,
    bar(0,30,163,10,"#92A79B")+bar(62,55,126,9,green)+dot(37,59.5,5,green)
      +group("translate(222 41)",spark)],
  ["Две ели",182,128,0.94,0.63,0.965,
    path("M100 121L121 85H103L128 49H115L143 11Q148 5 152 12L177 49H164L182 85H165L182 121Z",pine)
      +path("M3 116L29 78H16Q10 78 14 71L39 39H28Q22 39 27 33L57 3Q62 -2 67 3L97 33Q102 39 96 39H85L110 71Q114 78 108 78H95L121 116Q129 128 115 128H10Q-4 128 3 116Z")],
  ["Пиксельный салют",154,120,1.02,0.65,-0.071,
    path("M40 0H60V30H70V40H100V60H70V70H60V100H40V70H30V60H0V40H30V30H40Z")
      +bar(124,4,22,22,ice,0)+path("M114 60H134V80H154V100H134V120H114V100H94V80H114Z",pine)],
  ["Снежинка · Иней",200,200,3.52,-0.17,0.13,group("translate(100 100) rotate(24)",flake)],
  ["Снежинка · Розетка",200,200,3.34,0.612,0.119,group("translate(100 100) rotate(12)",rosette)],
  ["Снежинки · Метель",610,370,4.8,0.23,0.48,scatter],
];

for (const [i,[title,w,h,scale,dx,dy,body]] of items.entries()) {
  const id="hnw-decor-"+(8+i);
  if (process.argv.length>2 && !process.argv.slice(2).includes(id)) continue;
  const dir="library/assets/"+id;
  const old=await fs.readFile(dir+"/meta.json","utf8").then(JSON.parse).catch(err=>{
    if (err.code!=="ENOENT") throw err;
  });
  if ([10,11,13,15].includes(i+8)) {
    if (old && old.status !== "archived") await fs.writeFile(dir+"/meta.json",JSON.stringify({...old,status:"archived",updatedAt:new Date().toISOString()},null,2)+"\n");
    continue;
  }
  const k=2048/Math.max(w,h);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w*k)}" height="${Math.round(h*k)}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;
  const dims=await renderVector(dir,svg);
  const now=new Date().toISOString();
  const meta={
    id,name:"Новый год · "+title,category:"abstract",status:"approved",
    tags:["Новый год","декор логотипа","зима"],formats:[],safeZone:null,
    author:"GamePush",createdAt:now,source:{type:"generated",origin:id+".svg"},
    original:"original.svg",hasAlpha:true,dominant:i===4?ice:green,
    ...old,...dims,...(i>=8 ? {dominant:i===9?"#99EAB5":frost} : {}),logoPlacement:{scale,dx,dy,...(i>=8 ? {logoMask:"cutout",opacity:i===10?0.34:0.54} : {})},updatedAt:now
  };
  await fs.writeFile(dir+"/meta.json",JSON.stringify(meta,null,2)+"\n");
  console.log(id,title);
}
