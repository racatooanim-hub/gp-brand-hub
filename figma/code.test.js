import {it,expect} from "vitest";
import fs from "node:fs";
import vm from "node:vm";

function mockFigma(){
  const replies=[],page={selection:[],children:[]};
  function create(type){
    const data=new Map();
    const node={type,children:[],parent:page,visible:true,
      setPluginData:(k,v)=>data.set(k,v),getPluginData:k=>data.get(k),
      resize(w,h){this.width=w;this.height=h},
      appendChild(child){
        child.parent.children=child.parent.children.filter(c=>c!==child);
        this.children.push(child);child.parent=this;
      },
      remove(){this.removed=true;this.parent.children=this.parent.children.filter(c=>c!==this)},
      clone(){const copy=create(this.type);copy.name=this.name;return copy}
    };
    page.children.push(node);
    return node;
  }
  return {currentPage:page,showUI(){},commitUndo(){},viewport:{center:{x:0,y:0},scrollAndZoomIntoView(){}},
    ui:{postMessage:m=>replies.push(m)},replies,loadFontAsync:async()=>{},
    createFrame:()=>create("FRAME"),createRectangle:()=>create("RECTANGLE"),createText:()=>create("TEXT"),
    createImage:()=>({hash:"img"}),group(nodes,frame){
      const g=create("GROUP");frame.appendChild(g);nodes.forEach(n=>g.appendChild(n));return g;
    }};
}
it("вставка, обновление выбранного фрейма и защита чужого макета",async()=>{
  const figma=mockFigma();
  vm.runInNewContext(fs.readFileSync("figma/code.js","utf8"),{figma,__html__:""});
  const layer={transform:[1,0,0,1,80,40],opacity:1,name:"Заголовок",color:"#111311",text:"Новость",size:96,weight:700,family:"Roboto",spacing:0};
  const msg={layers:[layer],width:1080,height:1080,id:"1",name:"Пост",first:true,last:true};
  await figma.ui.onmessage(msg);
  const [frame]=figma.currentPage.selection;
  expect(frame.children[0].characters).toBe("Новость");
  expect(frame.children[0].relativeTransform).toEqual([[1,0,80],[0,1,40]]);
  await figma.ui.onmessage({...msg,id:"2",update:true});
  expect(figma.replies.at(-1).error).toBeTruthy();
  expect(frame.children[0].characters).toBe("Новость");
  await figma.ui.onmessage({...msg,update:true,layers:[{...layer,text:"Новая версия"}]});
  expect(figma.replies.at(-1).ok).toBe(true);
  expect(frame.children[0].characters).toBe("Новая версия");
  expect(figma.currentPage.children.some(n=>!n.visible && n.name.includes("До обновления"))).toBe(true);
});
