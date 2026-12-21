import fs from "node:fs/promises";
import { renderVector } from "./vector-assets.mjs";

const lime = "#1FDB01", snow = "#ffffff", ink = "#1c1d1b", paper = "#f2f3ed";
const titles = ["Гирлянда", "Подарки", "Зимняя рамка", "Открытка", "Ель с гирляндой", "Ветви", "Ёлка", "Контурная ель", "Венок"];
const decor = [
  ["Снежная шапка",432,186,snow,"M0 94C0 38 25 17 81 10C156 -3 278 -4 358 10C408 17 432 35 432 81C432 108 419 122 403 122C385 122 373 98 355 98C330 98 324 134 294 134C263 134 245 100 213 100C178 100 181 149 142 149C111 149 115 111 88 111C53 111 68 186 31 186C8 186 0 151 0 94Z"],
  ["Снежная волна",202,58,snow,"M0 43C0 25 40 0 71 0C92 0 103 9 124 9C139 9 148 5 163 5C183 5 202 15 202 25C202 39 179 41 163 36C131 26 121 58 94 58C77 58 68 40 52 40C36 40 25 53 12 53C4 53 0 50 0 43Z"],
  ["Полярная звезда",232,232,lime,"M114 2Q116 -2 118 2C132 92 141 100 230 114Q234 116 230 118C141 132 132 140 118 230Q116 234 114 230C100 140 91 132 2 118Q-2 116 2 114C91 100 100 92 114 2Z"],
];
const svg = (body,w=302,h=302,size=3072) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${Math.round(size*h/w)}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const dot = (x,y,r,c,stroke="none") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="${stroke}" stroke-width="1"/>`;
const rect = (x,y,w,h,r,c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`;
const shape = (d,c) => `<path d="${d}" fill="${c}"/>`;
const transform = (attr,content) => `<g transform="${attr}">${content}</g>`;
const mirror = s => s+transform("translate(302 0) scale(-1 1)",s);
const star = (x,y,r=11,hollow=false) => transform(`translate(${x} ${y}) scale(${r/10})`,`<path d="M0 -10Q2 -2 10 0Q2 2 0 10Q-2 2 -10 0Q-2 -2 0 -10Z" fill="${hollow?snow:lime}" stroke="${lime}" stroke-width=".8"/>`);
function design(n,dark) {
  const bg=dark?"#111311":paper, line=dark?"#535952":"#a8b6a4", high=dark?snow:ink;
  const [a,b,c]=dark?["#1b1d1a","#222621","#292e29"]:["#d7dad3","#e2e4dd","#fff"];
  const mint=dark?"#ccfac0":"#d4f7c7";
  const wire=(d,width=1)=>`<path d="${d}" stroke="${line}" stroke-width="${width}" stroke-linecap="round" fill="none"/>`;
  const lights=(pts,r=3)=>pts.map(([x,y,color=high])=>dot(x,y,r,color,!dark && [mint,snow].includes(color)?line:"none")).join("");
  const dust=(pts)=>pts.map(([x,y,r=1])=>dot(x,y,r,dark?"#acb2ae":"#c4cec1")).join("");
  const flakes=dust([[22,21],[41,34],[95,42,.7],[112,22],[131,40],[179,59,.8],[219,21],[246,39],[276,25],[281,44,.7],[128,257],[176,276],[134,274],[166,256,.7]]);
  let out="";
  switch(n) {
    case 1: case 3: {
      const first=n===1;
      const frame=first?"M40 164V81A25 25 0 0 1 65 56H144Q151 56 151 49.5T158 43H252A25 25 0 0 1 277 68V164":"M44 160V90Q44 70 64 70H143Q151 70 151 62.5T159 55H241Q261 55 261 75V160";
      const bulbs=first?[[40,89],[75,56],[121,56,mint],[182,43],[246,43,lime]]:[[75,70],[120,70,snow],[185,55,mint],[230,55],[261,107,lime]];
      out+=(first?flakes:dust([[26,35],[63,22],[99,48,2.4],[149,19,1.4],[265,30,2.5],[281,74],[239,85],[61,95,2.5],[28,88],[278,128],[116,253],[145,262],[162,276],[189,254,2.5]]));
      out+=wire(frame)+lights(bulbs,first?3.1:5)+star(first?25:22,131,first?9:11);
      const side=rect(-20,139,first?73:84,46,14,c)+rect(-20,177,first?96:103,46,16,b)+rect(-20,215,first?118:123,72,17,a);
      out+=mirror(side); break;
    }
    case 2:
      out+=dust([[40,40],[132,31],[276,49],[22,83],[76,77],[48,107],[211,76],[282,151],[244,175],[69,131],[20,203],[270,246],[284,221]]);
      out+=rect(109,76,84,108,23,c)+rect(86,143,130,103,23,b)+rect(60,210,182,112,23,a)+star(151,51,12);
      out+=wire("M-4 234H36A15 15 0 0 0 51 219V182A15 15 0 0 1 66 167H136A15 15 0 0 0 151 152V151A15 15 0 0 1 166 136H201A15 15 0 0 0 216 121V120A15 15 0 0 1 231 105H306")
        +lights([[51,203],[79,167],[125,167,mint],[179,136,lime],[242,105]],3.2);break;
    case 4: {
      const d="M-5 94H28Q50 94 50 72Q50 53 68 53H188Q198 53 198 44Q198 36 206 36H309";
      out+=dust([[48,36,2],[77,21],[111,25],[174,24],[238,20,1.6],[85,71],[217,57],[281,79],[28,229,1.5],[77,285],[199,258],[262,277,2],[277,246]]);
      out+=wire(d,.85)+transform("translate(-3.5 -3.5)",wire(d,.85))+lights([[76,47],[100,47],[123,47,snow],[147,47,mint],[171,47,lime]],3.5)+star(266,57,8,true);
      out+=transform("translate(0 -61)",wire("M-5 272H224Q252 272 252 245Q252 224 272 224H306")+wire("M-5 245H19Q51 245 51 277V305",1).replace(line,lime));break;
    }
    case 5: case 7: {
      const withGarland=n===5, top=withGarland?c:high, mid=withGarland?b:high, low=withGarland?a:high;
      out+=dust([[19,31],[40,40,1.4],[105,35],[218,31],[272,31],[279,47],[82,59],[246,87,1.6],[18,98],[263,118],[44,136],[23,172,1.5],[285,168],[27,225],[220,66],[279,222]]);
      out+=star(151,30,withGarland?10:11);
      out+=shape("M86 200L31 264C18 281 29 302 48 302H254C273 302 284 281 271 264L216 200Z",low);
      out+=shape("M112 123L59 179C45 194 59 211 74 211H228C243 211 257 194 243 179L190 123Z",mid);
      out+=shape(withGarland
        ? "M139 56Q151 44 163 56L226 123C235 134 228 151 215 151H87C74 151 67 134 76 123Z"
        : "M139 56Q151 44 163 56L213 106C223 118 215 129 202 129H100C87 129 79 118 89 106Z",top);
      if(withGarland){
        const branch=wire("M116 68L68 120Q52 141 77 155L43 192Q25 217 56 232L22 270Q9 286 20 305");
        out+=mirror(branch)+lights([[101,84],[86,100,mint],[66,167],[37,209,lime],[40,249,mint],[23,268],[196,84],[234,119,lime],[236,167],[265,209,mint],[262,249,lime],[279,268]],2.7);
      }else out+=lights([[115,68],[192,73],[84,139,mint],[215,139,lime],[61,222],[252,228]],3.5);
      break;
    }
    case 6: {
      const corner=rect(-28,176,59,25,13,c)+rect(-28,201,84,25,13,b)+rect(-28,226,109,25,13,c)+rect(-28,251,134,25,13,a)+rect(-28,276,159,26,13,c)
        +wire("M-4 132L158 294",.8)+lights([[22,158],[51,187,mint],[81,217],[110,246,lime],[140,276],[158,294]],2.5);
      out+=transform("translate(0 78)",dust([[16,17,1.7],[42,18,1.6],[71,19],[38,38,1.7],[17,43],[24,73],[35,61],[61,30,1.7]]));
      out+=corner+transform("translate(0 96) rotate(180 151 151)",corner)+dust([[229,284],[243,272],[259,262],[272,241],[288,285],[286,259]])+star(189,94,10);break;
    }
    case 8: {
      out+=star(151,56,9)+dust([[43,37,2],[89,30],[109,38],[195,28],[244,35],[269,40,1.6],[59,69,2],[98,73],[207,56,1.7],[221,69],[44,97],[98,97],[265,97]]);
      out+=mirror(wire("M110 97H74Q64 97 64 107V144Q64 155 54 155Q44 155 44 166V203Q44 214 34 214Q25 214 25 225V266Q25 277 36 277H116",1.25)
        +wire("M110 113H91Q80 113 80 124V160Q80 171 70 171Q59 171 59 182V219Q59 230 70 230H116"));
      out+=lights([[64,130],[44,187,snow],[238,134],[258,193,mint],[277,246,lime]],4);break;
    }
    case 9: {
      out+=star(203,109,11)+dust([[23,104,2.3],[41,96],[57,104,1.8],[73,98],[16,125],[28,133,2],[59,120],[29,158],[16,146],[229,276],[262,269],[279,260,2],[258,284],[243,277],[280,279,2]]);
      out+=wire("M72 156C39 96 110 72 170 109L233 161C272 205 208 270 129 228Z",1.15);
      out+=lights([[64,125],[86,96,snow],[116,91],[236,216,lime],[211,235,mint],[174,241]],4.5);
      const bars=[b,a,high].map((color,i)=>rect(-68,-19-i*38,136,38,12,color)).join("");
      out+=transform("translate(248 180) rotate(45)",bars)+transform("translate(92 207) rotate(45)",rect(-90,-19,168,38,12,a)+rect(-133,19,240,38,12,b));break;
    }
  }
  const offset=[0,51,48,41,61,0,0,0,0,0][n];
  if (offset) out=transform("translate(0 "+offset+")",out);
  if (n===5 || n===7) out=transform("translate(39.26 78.52) scale(.74)",out);
  if (n===8) out=transform("translate(27.18 54.36) scale(.82)",out);
  return svg(rect(0,0,302,302,0,bg)+out);
}
async function save(id,name,content,dominant,theme,other) {
  if(process.argv.length>2 && !process.argv.slice(2).includes(id)) return;
  const dir="library/assets/"+id;
  const old=await fs.readFile(dir+"/meta.json","utf8").then(JSON.parse).catch(err=>{if(err.code!=="ENOENT")throw err;});
  const now=new Date().toISOString();
  const dims=await renderVector(dir,content);
  if(other) await renderVector(dir,other,true);
  const doc={id,name,category:theme?"backgrounds":"abstract",nativeTheme:theme,status:"approved",
    tags:["Новый год",theme?"фон":"декор логотипа"],formats:[],safeZone:null,author:"GamePush",createdAt:old?.createdAt??now,updatedAt:now,
    source:{type:"generated",origin:id+".svg"},original:"original.svg",...dims,hasAlpha:!theme,dominant};
  await fs.writeFile(dir+"/meta.json",JSON.stringify(doc,null,2)+"\n");
  console.log(id,dims.width,dims.height);
}
for (const [i,[name,w,h,color,d]] of decor.entries())
  await save("hnw-decor-"+(i+1),"Новый год · "+name,svg(shape(d,color),w,h,2048),color);
for (let n=1;n<=9;n++) {
  const dark=[1,2,5,6,7].includes(n);
  await save("hnw-bg-"+n,"Новый год "+n+" · "+titles[n-1],design(n,dark),dark?"#111311":paper,dark?"dark":"light",design(n,!dark));
}

const garland = '<path d="M4 4C8 67 52 110 98 110C162 110 170 73 241 73C303 73 318 134 382 134S461 73 523 73C594 73 602 110 666 110C712 110 756 67 760 4" fill="none" stroke="#a8b6a4" stroke-width="7" stroke-linecap="round"/>'
  + [[98,110,ink],[241,73,ink],[382,134,snow],[523,73,"#d4f7c7"],[666,110,lime]]
    .map(([x,y,color])=>dot(x,y,26,color,[snow,"#d4f7c7"].includes(color)?"#a8b6a4":color).replace('stroke-width="1"','stroke-width="5"')).join("");
const flurry = [[7,117,7],[57,84,14],[77,167,14],[82,20,14],[98,123,7],[117,74,7],[148,7,7],[154,119,14],[154,180,7],[195,59,14]]
  .map(([x,y,r])=>dot(x,y,r,"#c9ccc5")).join("");
const parts = [
  ["Снежный купол",460,210,snow,shape("M0 139C0 52 109 0 230 0C355 0 460 53 460 132C460 154 449 168 432 168C416 168 405 149 386 149C353 149 358 210 314 210C269 210 275 151 226 151C199 151 181 183 153 183C119 183 112 149 89 149C69 149 48 176 29 176C12 176 0 160 0 139Z",snow)],
  ["Гирлянда с огоньками",764,163,"#a8b6a4",garland],
  ["Звезда с тонкими лучами",196,196,lime,shape("M98 0C107 75 121 89 196 98C121 107 107 121 98 196C89 121 75 107 0 98C75 89 89 75 98 0Z",lime)],
  ["Россыпь снега",209,187,"#c9ccc5",flurry],
];
for (const [i,[name,w,h,color,body]] of parts.entries())
  await save("hnw-decor-"+(i+4),"Новый год · "+name,svg(body,w,h,2048),color);
