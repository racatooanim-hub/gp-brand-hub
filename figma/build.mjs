import {build} from "esbuild";
import {zipSync} from "fflate";
import fs from "node:fs";
const out="build/GamePush-Figma";
fs.mkdirSync(out,{recursive:true});
async function bundle(name,target){
  const result=await build({entryPoints:["figma/"+name+".js"],bundle:true,format:"iife",platform:"browser",target,write:false,charset:"utf8",legalComments:"none"});
  return result.outputFiles[0].text;
}
const html=fs.readFileSync("figma/ui.html","utf8");
const js=await bundle("ui","chrome100");
fs.writeFileSync(out+"/ui.html",html.replace("/*bundle*/",()=>js.replace(/<\/script/gi,"<\\/script")));
fs.writeFileSync(out+"/code.js",await bundle("code","es2017"));
for(const name of ["manifest.json","README.md"])fs.copyFileSync("figma/"+name,out+"/"+name);
const files=Object.fromEntries(["manifest.json","README.md","code.js","ui.html"].map(name=>[name,fs.readFileSync(out+"/"+name)]));
fs.writeFileSync(out+".zip",zipSync(files));
