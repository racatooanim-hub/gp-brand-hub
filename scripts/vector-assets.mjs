import sharp from "sharp";
import fs from "node:fs/promises";

export async function renderVector(dir, svg, alternate = false) {
  const input = Buffer.from(svg);
  const image = await sharp(input).webp({lossless:true, effort:5}).toBuffer();
  const {width,height} = await sharp(image).metadata();
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(dir + (alternate ? "/alternate.svg" : "/original.svg"),input);
  await fs.writeFile(dir + (alternate ? "/alternate.webp" : "/image.webp"),image);
  await sharp(image).resize(480,480,{fit:"inside"}).webp({lossless:true})
    .toFile(dir + (alternate ? "/alternate-preview.webp" : "/preview.webp"));
  return {width,height,bytes:input.length};
}

const lightToDark = {
  "#f2f3ed":"#111311", "#a8b6a4":"#4d564c", "#e0e2db":"#1b1e1b",
  "#1c1d1b":"#272c27", "#d6d9d2":"#292e29", "#e2e4dd":"#373d37", "#131512":"#252a25",
};
const darkToLight = {
  "#111311":"#f2f3ed", "#4d564c":"#a8b6a4", "#1b1e1b":"#e0e2db",
  "#242924":"#1c1d1b", "#292e29":"#d6d9d2", "#222622":"#1c1d1b", "#262826":"#1c1d1b",
};
export async function geometryPair(dir, svg, dark) {
  const palette = dark ? darkToLight : lightToDark;
  const alt = svg.replace(/#[a-f0-9]{6}/gi, hex => palette[hex] ?? hex);
  await renderVector(dir,alt,true);
  return dark ? "dark" : "light";
}
