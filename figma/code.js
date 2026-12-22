figma.showUI(__html__,{width:420,height:610});
const send=msg=>figma.ui.postMessage(msg);
function solid(value){
  const rgb=value.startsWith("#")?value.slice(1).match(/../g).map(x=>parseInt(x,16)):value.match(/[\d.]+/g).map(Number);
  return {type:"SOLID",color:{r:rgb[0]/255,g:rgb[1]/255,b:rgb[2]/255},opacity:rgb[3]??1};
}
async function makeNode(frame,l,warnings){
  let node;
  if(l.text){
    const style=({300:"Light",400:"Regular",500:"Medium",600:"Bold",700:"Bold",800:"Black",900:"Black"})[l.weight] || "Regular";
    let font={family:l.family,style};
    try{await figma.loadFontAsync(font)}catch{
      warnings.add("Шрифт заменён на Inter");
      font={family:"Inter",style:"Regular"};
      await figma.loadFontAsync(font);
    }
    node=figma.createText();
    frame.appendChild(node);
    node.fontName=font;
    node.fontSize=l.size;
    node.textAutoResize="WIDTH_AND_HEIGHT";
    node.lineHeight={unit:"PIXELS",value:l.size};
    node.letterSpacing={unit:"PIXELS",value:l.spacing};
    node.characters=l.text;
    node.fills=[solid(l.color)];
  }else{
    if(l.svg){
      try{
        node=figma.createNodeFromSvg(l.svg);
        frame.appendChild(node);
        node.rescale(l.width/node.width);
        if(Math.abs(node.height-l.height)>1) throw Error("Пропорции SVG");
      }catch(err){
        if(node) node.remove();
        if(!l.bytes) throw err;
        node=null;
        warnings.add("Часть SVG вставлена как PNG");
      }
    }
    if(!node){
      node=figma.createRectangle();
      frame.appendChild(node);
      node.resize(l.width,l.height);
      node.fills=l.bytes?[{type:"IMAGE",scaleMode:"FILL",imageHash:figma.createImage(l.bytes).hash}]:[solid(l.color)];
    }
  }
  node.name=l.name;
  node.opacity=l.opacity;
  if(l.blend) node.blendMode=l.blend;
  const [a,b,c,d,x,y]=l.transform;
  node.relativeTransform=[[a,c,x],[b,d,y]];
  if(l.hidden) node.visible=false;
  return node;
}
let batch=[],cursor=0,origin,previous;
async function insert(msg){
  const {layers,width,height,id,name}=msg;
  if(msg.first){
    batch=[];cursor=0;origin=figma.viewport.center;
    previous=figma.currentPage.selection.slice();
  }
  const old=msg.update && previous.find(n=>n.type==="FRAME" && n.getPluginData("gp-post")===id);
  if(msg.update && !old) throw Error("Выберите импортированный фрейм этого поста, языка и формата.");
  const warnings=new Set();
  const frame=figma.createFrame();
  try{
    frame.name=name;
    frame.setPluginData("gp-post",id);
    frame.resize(width,height);
    frame.fills=[];
    frame.clipsContent=true;
    frame.x=Math.round(origin.x+cursor);
    frame.y=Math.round(origin.y-height/2);
    const groups=new Map();
    for(const l of layers){
      let mask;
      if(l.mask){
        mask=await makeNode(frame,{...l,name:"Маска",bytes:l.mask,opacity:1},warnings);
        mask.isMask=true;
        mask.maskType="ALPHA";
      }
      let node=await makeNode(frame,l,warnings);
      if(mask) {node=figma.group([mask,node],frame);node.name="Фото в рамке"}
      if(!groups.has(l.group)) groups.set(l.group,{name:l.section,nodes:[]});
      groups.get(l.group).nodes.push(node);
    }
    for(const group of groups.values()){
      if(group.nodes.length>1) {
        const pos=frame.children.indexOf(group.nodes[0]);
        figma.group(group.nodes,frame,pos).name=group.name;
      }
    }
    if(old){
      const backup=old.clone();
      backup.visible=false;
      backup.name="До обновления · "+old.name;
      backup.setPluginData("gp-post","");
      const children=old.children.slice();
      for(const child of frame.children.slice()) old.appendChild(child);
      for(const child of children) child.remove();
      old.resize(width,height);
      old.name=name;
      frame.remove();
    }
    cursor+=width+96;
    batch.push(old||frame);
    if(msg.last){
      figma.currentPage.selection=batch;
      figma.viewport.scrollAndZoomIntoView(batch);
      figma.commitUndo();
    }
    send({ok:true,warnings:Array.from(warnings)});
  }catch(e){if(!frame.removed) frame.remove();throw e}
}
figma.ui.onmessage=async msg=>{
  if(msg.open){figma.openExternal("https://gp-brand-hub.racatoo-anim.workers.dev/#/studio");return}
  try{await insert(msg)}catch(e){send({error:String(e.message||e)})}
};
