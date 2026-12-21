import fs from "node:fs/promises";
import { renderVector } from "./vector-assets.mjs";

const green = "#1FDB01", ice = "#A7C9D1", mint = "#C7F5BF", pine = "#099C38";
const path = (d,fill=green) => `<path d="${d}" fill="${fill}"/>`;
const dot = (cx,cy,r,fill) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
const bar = (x,y,w,h,fill,rx=h/2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
const line = (d,color,width) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const group = (transform,body) => `<g transform="${transform}">${body}</g>`;
const spark = path("M0 -40Q6 -6 40 0Q6 6 0 40Q-6 6 -40 0Q-6 -6 0 -40Z");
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
    path("M0 9Q0 0 10 0H187Q197 0 197 9Q197 20 180 20H168L157 60Q154 68 151 60L142 20H112L99 84Q96 94 92 84L78 20H52L44 46Q40 55 37 46L28 20H11Q0 20 0 9Z",ice)
      +bar(0,0,197,13,"#EDF7F8",6)],
  ["Комета",262,82,1.13,0.315,-0.139,
    bar(0,30,163,10,"#92A79B")+bar(62,55,126,9,green)+dot(37,59.5,5,green)
      +group("translate(222 41)",spark)],
  ["Две ели",182,128,0.94,0.63,0.965,
    path("M100 121L121 85H103L128 49H115L143 11Q148 5 152 12L177 49H164L182 85H165L182 121Z",pine)
      +path("M3 116L29 78H16Q10 78 14 71L39 39H28Q22 39 27 33L57 3Q62 -2 67 3L97 33Q102 39 96 39H85L110 71Q114 78 108 78H95L121 116Q129 128 115 128H10Q-4 128 3 116Z")],
  ["Пиксельный салют",154,120,1.02,0.65,-0.071,
    path("M40 0H60V30H70V40H100V60H70V70H60V100H40V70H30V60H0V40H30V30H40Z")
      +bar(124,4,22,22,ice,0)+path("M114 60H134V80H154V100H134V120H114V100H94V80H114Z",pine)],
];

for (const [i,[title,w,h,scale,dx,dy,body]] of items.entries()) {
  const id="hnw-decor-"+(8+i);
  if (process.argv.length>2 && !process.argv.slice(2).includes(id)) continue;
  const dir="library/assets/"+id;
  const old=await fs.readFile(dir+"/meta.json","utf8").then(JSON.parse).catch(err=>{
    if (err.code!=="ENOENT") throw err;
  });
  const k=2048/Math.max(w,h);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w*k)}" height="${Math.round(h*k)}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;
  const dims=await renderVector(dir,svg);
  const now=new Date().toISOString();
  const meta={
    id,name:"Новый год · "+title,category:"abstract",status:"approved",
    tags:["Новый год","декор логотипа","зима"],formats:[],safeZone:null,
    author:"GamePush",createdAt:now,source:{type:"generated",origin:id+".svg"},
    original:"original.svg",hasAlpha:true,dominant:i===4?ice:green,
    ...old,...dims,logoPlacement:{scale,dx,dy},updatedAt:now
  };
  await fs.writeFile(dir+"/meta.json",JSON.stringify(meta,null,2)+"\n");
  console.log(id,title);
}
