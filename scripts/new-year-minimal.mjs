import { largeDesigns } from "./winter-large.mjs";
import fs from "node:fs/promises";
import { renderVector } from "./vector-assets.mjs";

const dark = { base: "#111311", wire: "#4A4D4A", tones: ["#1A1D1A", "#222622", "#2A2E2A"] };
const light = { base: "#F2F3ED", wire: "#98A595", tones: ["#E4E7DF", "#D7DCD3", "#C7CFC4"] };
const pearl = { leftBall: { fill: "#F2F4F0", shade: "#FAFBF8" }, base: "#D8DDD8", wire: "#A4B1A8", tones: ["#F9FAF6", "#EFF2EB", "#F2F4F0"] };
const green = "#1FDB01";

const spark = (x, y, r = 51.2) =>
  `<path transform="translate(${x} ${y}) scale(${r / 100})" d="M0 -100 C10 -27 27 -10 100 0 C27 10 10 27 0 100 C-10 27 -27 10 -100 0 C-27 -10 -10 -27 0 -100Z" fill="${green}"/>`;
const line = (d, color) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="2"/>`;
const tier = (width, y, r, color) =>
  `<rect x="${1024 - width / 2}" y="${y}" width="${width}" height="700" rx="${r}" fill="${color}"/>`;

function tree({tones}) {
  return tier(574, 1524, 140, tones[2]) + tier(984, 1702, 148, tones[1])
    + tier(1434, 1880, 152, tones[0]) + spark(1024, 1446);
}

function step({wire}, soft) {
  const corner = soft
    ? "M-2 614.4H60C252 614.4 189 327.68 527 327.68"
    : "M-2 614.4H96A130 130 0 0 0 226 484.4V483.68A156 156 0 0 1 382 327.68";
  const rise = soft
    ? "H1320C1468 327.68 1399.2 204.8 1547.2 204.8H2050"
    : "H1393.6A40 40 0 0 0 1433.6 287.68V244.8A40 40 0 0 1 1473.6 204.8H2050";
  const [x,y] = soft ? [1664,204.8] : [768,327.68];
  return line(corner + rise, wire) + `<circle cx="${x}" cy="${y}" r="16.384" fill="${green}"/>`;
}

function slope({tones}) {
  return `<path d="M1126.4 2048L1840 1445.4Q2048 1269.76 2152 1269.76V2112H1126.4Z" fill="${tones[1]}"/>`
    + spark(1864, 1540);
}

function orbit({tones,wire}, top=-1) {
  return line("M300 "+top+"V151",wire)
    + `<rect x="267" y="133" width="66" height="55" rx="14" fill="${tones[2]}"/>
<circle cx="300" cy="370" r="209" fill="${tones[1]}"/>
<path d="M128 489A209 209 0 0 0 472 251Q431 536 128 489Z" fill="${tones[0]}"/>
<ellipse cx="300" cy="370" rx="302" ry="76" transform="rotate(-32 300 370)" fill="none" stroke="${wire}" stroke-width="2"/>`
    + spark(556.11,209.96,46);
}

const designs = [
  ["Ярусы", tree],
  ["Ступень", p => step(p,false)],
  ["Плавный подъём", p => step(p,true)],
  ["Диагональ", slope],
  ["Орбита", orbit],
  ...largeDesigns,
];

for (const [i,[title,design]] of designs.entries()) {
  const id = "hnw-bg-" + (10+i);
  if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) continue;
  const dir = "library/assets/" + id;
  const old = await fs.readFile(dir+"/meta.json","utf8").then(JSON.parse).catch(err => {
    if (err.code !== "ENOENT") throw err;
  });
  const size = i < 5 ? 2048 : 3072;
  const svg = p => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 2048 2048">
<rect width="2048" height="2048" fill="${p.base}"/>
${design(p)}
</svg>\n`;
  const dims = await renderVector(dir,svg(dark));
  await renderVector(dir,svg(id === "hnw-bg-15" ? pearl : light),true);
  const now = new Date().toISOString();
  const meta = {
    id, name: "Новый год " + (10+i) + " · " + title, category: "backgrounds",
    nativeTheme: "dark", status: "approved", tags: ["Новый год","фон","минимализм"],
    formats: [], safeZone: null, author: "GamePush", createdAt: now,
    source: {type:"generated",origin:id+".svg"}, original:"original.svg",
    hasAlpha:false, dominant:dark.base, ...old, ...dims, updatedAt:now,
  };
  await fs.writeFile(dir+"/meta.json",JSON.stringify(meta,null,2)+"\n");
  console.log(meta.name);
}

const objectId = "hnw-decor-19";
if (process.argv.length === 2 || process.argv.includes(objectId)) {
  const dir = "library/assets/" + objectId;
  const svg = p => `<svg xmlns="http://www.w3.org/2000/svg" width="1820" height="2048" viewBox="-20 -140 640 720">${orbit(p,-141)}</svg>\n`;
  const dims = await renderVector(dir,svg(dark));
  await renderVector(dir,svg(light),true);
  const old = await fs.readFile(dir+"/meta.json","utf8").then(JSON.parse).catch(err => {
    if (err.code !== "ENOENT") throw err;
  });
  const now = new Date().toISOString();
  const meta = {
    id:objectId, name:"Новый год · Шар с орбитой", category:"abstract",
    nativeTheme:"dark", status:"approved", tags:["Новый год","декор логотипа","шар"],
    formats:[], safeZone:null, author:"GamePush", createdAt:now,
    source:{type:"generated",origin:objectId+".svg"}, original:"original.svg",
    hasAlpha:true, dominant:dark.tones[1], ...old, ...dims,
    logoPlacement:{scale:7.1,dx:0,dy:-0.20,logoMask:"behind"}, updatedAt:now
  };
  await fs.writeFile(dir+"/meta.json",JSON.stringify(meta,null,2)+"\n");
}
