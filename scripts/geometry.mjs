import { geometryPair } from "./vector-assets.mjs";
import sharp from "sharp";
import fs from "node:fs/promises";

const lime = "#1FDB01", ink = "#1c1d1b";
const path = (d, color, width=4) => '<path d="'+d+'" stroke="'+color+'" stroke-width="'+width+'" stroke-linecap="round" fill="none"/>';
const dot = (x,y,r=12,color=lime) => '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+color+'"/>';
const block = (x,y,w,r,color) => '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="1100" rx="'+r+'" fill="'+color+'"/>';
const bend = 'M-10 760H170Q285 760 285 645V515Q285 410 390 410H1040';
const wire = 'M-10 780H96Q204 780 204 672V570Q204 496 278 496H640Q680 496 680 456Q680 424 712 424H1040';
const slope = 'M340 1040L619 686Q636 665 630 645Q624 624 646 605Q662 590 677 592Q695 595 706 580L914 315Q934 290 966 290H1040';
const flow = 'M-10 740H320C534 740 390 520 580 520H1040';
const notch = '<path d="M512 474H755A167 167 0 0 0 922 641V1024H512Z" fill="';
const layers = (d,c,w) => path(d,c,w)+'<g transform="translate(-14 -14)">'+path(d,c,w)+'</g>';
function rings(x,y,s,r,c,w,accent=true) {
  return [0,1,2,3].map(i=>{
    const a=s+i*176;
    return '<rect x="'+(x-a/2)+'" y="'+(y-a/2)+'" width="'+a+'" height="'+a+'" rx="'+(r+i*r*.48)+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" opacity="'+(1-i*.17)+'"/>';
  }).join("")+(accent?path("M"+(x-74)+" "+(y-s/2-88)+"h148",lime,10):"");
}
const steps = (a,b,c) => block(170,632,228,54,a)+block(398,506,228,54,b)+block(626,701,228,54,c);
const names = ["Ступени","Диагональ","Орбиты","Арка","Ступени","Фокус","Маршрут","Дуэт","Вырез","Арка","Сияние","Волна"];
async function save(id,name,content,bg,dark=false,view="0 0 1024 1024") {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) return;
  const dir="library/assets/"+id;
  const previous = await fs.readFile(dir+"/meta.json","utf8").then(JSON.parse).catch(err => {
    if (err.code !== "ENOENT") throw err;
    return null;
  });
  const [,,width,height]=view.split(" ").map(Number);
  const k=bg?3:2048/Math.max(width,height);
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+Math.round(width*k)+'" height="'+Math.round(height*k)+'" viewBox="'+view+'">'+content+'</svg>';
  const bytes=Buffer.from(svg);
  const img=await sharp(bytes).webp({lossless:true,effort:5}).toBuffer();
  const meta=await sharp(img).metadata();
  const now=new Date().toISOString();
  const doc={id,name,category:bg?"backgrounds":"abstract",status:"approved",tags:["Геометрия",bg?dark?"тёмный":"светлый":"фигура"],formats:[],safeZone:null,author:"GamePush",createdAt:previous?.createdAt ?? now,updatedAt:now,source:{type:"generated",origin:id+".svg"},original:"original.svg",width:meta.width,height:meta.height,hasAlpha:!bg,dominant:bg?dark?"#111311":"#f2f3ed":lime,bytes:bytes.length};
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(dir+"/original.svg",svg);
  await fs.writeFile(dir+"/image.webp",img);
  await sharp(img).resize(480,480,{fit:"inside"}).webp({lossless:true}).toFile(dir+"/preview.webp");
  if (bg) doc.nativeTheme = await geometryPair(dir,svg,dark);
  await fs.writeFile(dir+"/meta.json",JSON.stringify(doc,null,2)+"\n");
  console.log(id,img.length);
}
for(let n=4;n<=15;n++){
  const dark=[7,8,9,14].includes(n);
  const line=dark?"#4d564c":"#a8b6a4";
  const base='<rect width="1024" height="1024" fill="'+(dark?"#111311":"#f2f3ed")+'"/>';
  const glow='<defs><radialGradient id="halo"><stop stop-color="#148333" stop-opacity=".55"/><stop offset="1" stop-color="#148333" stop-opacity="0"/></radialGradient></defs><circle cx="750" cy="945" r="486" fill="url(#halo)"/>';
  let body="";
  switch(n) {
    case 4: case 8: body=steps(dark?"#1b1e1b":"#e0e2db",dark?"#242924":ink,dark?"#292e29":"#d6d9d2")+path(bend,line)+dot(512,492);break;
    case 5: body=path(slope,line)+'<path d="M413 1024L942 346Q957 326 987 326H1024V1024Z" fill="'+ink+'"/>'+dot(977,376);break;
    case 6: body=rings(750,714,248,62,line,4);break;
    case 7:
      body=block(341,449,342,171,"#222622")
        +path("M-8 896H102A103 103 0 0 0 205 793V614A102 102 0 0 1 307 512H627A40 40 0 0 0 667 472A40 40 0 0 1 707 432H1040",line)
        +dot(512,512,14);
      break;
    case 13:
      body=block(342,512,340,170,ink)
        +path("M-8 904H84Q204 904 204 784V580Q204 466 320 466H634Q682 466 682 418Q682 394 718 394H1040",line)
        +dot(512,544);
      break;
    case 9: body=rings(565,676,346,32,line,4);break;
    case 10: body=layers(wire,line,3.5)+path("M690 1032V952Q690 904 738 904H914",lime,5)+dot(914,904,9);break;
    case 11: body=path(bend,line)+block(410,512,284,142,ink)+block(639,634,284,142,"#e2e4dd")+dot(552,546,9);break;
    case 12: body=layers("M-10 876H302Q430 876 430 748V506Q430 390 546 390H1040",line,3.5)+notch+ink+'"/>'+dot(565,527,14,"#fff");break;
    case 14: body=glow+layers("M-10 704H442C624 704 478 402 748 402H1040",line,4)+block(602,444,296,148,"#262826")+dot(750,481,8);break;
    case 15: body=block(408,400,340,170,"#131512")+layers(flow,line,4)+dot(578,443,10);break;
  }
  await save("geo-bg-"+n,"Геометрия "+n+" · "+names[n-4]+" · "+(dark?"тёмный":"светлый"),base+body,true,dark);
}
for(const [id,name,svg,view] of [
  ["wire","Двойной маршрут",layers(wire,lime,9),"-16 404 1062 382"],
  ["flow","Волна",layers(flow,lime,9),"-16 500 1062 246"],
  ["slope","Диагональ",path(slope,lime,12),"333 282 714 765"],
  ["rings","Орбиты",rings(512,512,318,74,lime,12,false),"82 82 860 860"],
  ["focus","Фокус",rings(512,512,318,30,lime,12,false),"82 82 860 860"],
  ["steps","Три ступени",steps(lime,lime,lime),"170 506 684 518"],
  ["arch","Арка",block(342,512,340,170,lime),"342 512 340 512"],
  ["notch","Вырез",notch+lime+'"/>',"512 474 410 550"],
  ["signal","Сигнал",path("M0 400H250Q350 400 350 300Q350 200 450 200H600Q700 200 700 100Q700 0 800 0H984",lime,12)+dot(984,0,24),"-7 -25 1016 432"]
]) await save("geo-abs-"+id,"Геометрия · "+name,svg,false,false,view);
