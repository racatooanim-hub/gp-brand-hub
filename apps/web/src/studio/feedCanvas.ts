export type Network = "vk" | "tg" | "community";
type Art = { post:HTMLCanvasElement; avatar?:HTMLCanvasElement; cover?:HTMLCanvasElement; logo?:HTMLImageElement };

export function paintFeed(canvas:HTMLCanvasElement, network:Network, art:Art, caption:string) {
  const tg = network === "tg", community = network === "community";
  const W = tg ? 780 : 1000;
  const w = tg ? 440 : 540, h = Math.round(w * art.post.height/art.post.width);
  const x = tg ? 89 : 186, y = tg ? 136 : 191;
  const ctx=canvas.getContext("2d")!;
  const font = (size:number,bold=false) => (bold?"bold ":"")+size+"px Arial";
  ctx.font=font(15);
  const lines:string[]=[];
  for(const para of caption.trim().split("\n")) {
    let line="";
    for(const word of para.split(/(\s+)/)) {
      if(ctx.measureText(line+word).width>w-38 && line) {lines.push(line.trimEnd()); line="";}
      for(const ch of word) {
        if(ctx.measureText(line+ch).width>w-38) {lines.push(line);line="";}
        line+=ch;
      }
    }
    if(caption.trim()) lines.push(line);
  }
  const cap=lines.length*21;
  const H=community?640:y+h+cap+(tg?180:112);
  canvas.width=W*2;canvas.height=H*2;
  ctx.scale(2,2);
  ctx.imageSmoothingQuality="high";
  const grey="#788595", blue="#447bba", ink="#16181b", white="#fff", purple="#ca8ce1";
  function box(x:number,y:number,w:number,h:number,r:number,color:string) {
    ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=color;ctx.fill();
  }
  function text(s:string,x:number,y:number,size:number,color=ink,bold=false) {
    ctx.fillStyle=color;ctx.font=font(size,bold);ctx.fillText(s,x,y);
  }
  function line(path:string,x:number,y:number,color:string,width=1.7) {
    ctx.save();ctx.translate(x,y);ctx.strokeStyle=color;ctx.lineWidth=width;
    ctx.lineJoin="round";ctx.lineCap="round";ctx.stroke(new Path2D(path));ctx.restore();
  }
  function photo(img:HTMLCanvasElement,x:number,y:number,w:number,h:number,r:number) {
    const k=Math.max(w/img.width,h/img.height);
    ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.clip();
    ctx.drawImage(img,x+(w-img.width*k)/2,y+(h-img.height*k)/2,img.width*k,img.height*k);ctx.restore();
  }
  function avatar(x:number,y:number,d:number) {
    if(art.avatar) return photo(art.avatar,x,y,d,d,d/2);
    box(x,y,d,d,d/2,"#191b18");
    if(art.logo) {
      const lw=d*.76,lh=lw*art.logo.height/art.logo.width;
      ctx.drawImage(art.logo,x+(d-lw)/2,y+(d-lh)/2,lw,lh);
    } else text("GP",x+d*.16,y+d*.64,d*.4,"#1fdb01",true);
  }
  function dots(x:number,y:number,vertical=false) {
    for(let i=0;i<3;i++) box(x+(vertical?0:i*6),y+(vertical?i*6:0),3.5,3.5,2,vertical?white:grey);
  }
  const search="M16 9A7 7 0 1 1 2 9A7 7 0 1 1 16 9M14 14L21 21";
  const share="M2 18Q3 6 13 6V1L23 10L13 19V14Q6 13 2 18Z";
  const chat="M3 2H17Q21 2 21 6V13Q21 17 17 17H10L4 21V17Q1 17 1 13V6Q1 2 3 2Z";
  const heart="M11 20L3 12C-4 4 6 -2 11 5C16 -2 26 4 19 12Z";
  const title="GamePush. Игровой бэкенд и SDK. Дистрибуция игр";
  if(tg) {
    box(0,0,W,H,0,"#09090e");
    const pattern=[heart, "M1 11L23 2L17 23L10 15L1 11L20 4L10 15L9 21L13 17", "M11 0L14 8L23 10L15 14L16 23L10 17L2 21L5 13L0 6L8 7Z", "M2 8Q3 3 9 5H17Q23 3 24 11L26 19Q25 23 21 20L17 16H9L4 21Q0 22 0 17ZM5 11H11M8 8V14M18 10H19M21 13H22"];
    for(let j=0;j<H/55;j++)for(let i=0;i<15;i++){
      ctx.save();ctx.translate(i*59+(j%2)*30,j*55+6);ctx.rotate(Math.sin(i*3+j)*.6);
      line(pattern[(i+3*j)%4],0,0,"#272432",1.3);box(37,34,4,4,2,"#252331");ctx.restore();
    }
    box(78,14,624,62,31,"#232327");avatar(86,21,48);
    text("GamePush SDK: новости и обновления",148,41,17,white,true);
    text("662 подписчика",148,61,14,"#aaaab1");line(search,610,33,white,2);dots(667,37,true);
    box(318,90,144,30,15,"#242435");text("Сегодня",361,111,15,white,true);
    box(x-3,y-3,w+6,h+cap+107,18,"#232327");
    photo(art.post,x,y,w,h,15);
    const foot=y+h+cap;
    lines.forEach((s,i)=>text(s,x+16,y+h+24+21*i,15,white));
    box(x+12,foot+14,60,30,15,"#443149");
    text("♥  6",x+23,foot+35,17,purple,true);text("284   ·   19:45",x+w-104,foot+36,13,"#b7b6be");
    box(x,foot+56,w,1,0,"#38383d");line(chat,x+16,foot+69,purple);
    text("Оставить комментарий",x+50,foot+86,15,purple,true);
    line("M0 0L6 6L0 12",x+w-26,foot+74,purple);
    box(x+w+17,foot+60,42,42,21,"#292837");line(share,x+w+26,foot+70,white);
    box(78,H-60,624,48,24,"#232327");line(chat,98,H-48,white);
    text("Отключить звук",330,H-30,15,white,true);
    return;
  }
  box(0,0,W,H,0,"#edeef0");box(0,0,W,52,0,white);
  box(24,11,30,30,9,"#07f");text("VK",27,32,17,white,true);text("вконтакте",62,33,19,ink,true);
  box(186,9,230,34,10,"#eff1f4");line(search,198,14,grey);text("Поиск",230,32,15,grey);
  line("M2 16H20L18 13V8A7 7 0 0 0 4 8V13ZM9 20Q11 23 13 20",447,15,grey);
  avatar(934,8,36);
  const menu=[
    ["Профиль","M11 21A10 10 0 1 0 11 1A10 10 0 1 0 11 21M11 12A3 3 0 1 0 11 6A3 3 0 1 0 11 12M5 18Q11 11 17 18"],
    ["Лента","M2 3H20V19H2ZM2 8H20M6 12H16M6 15H13"],
    ["Мессенджер",chat],["Друзья","M8 11A4 4 0 1 0 8 3A4 4 0 1 0 8 11M1 20Q1 13 8 13Q15 13 15 20ZM16 4Q22 7 16 11M17 14Q21 15 21 20"],
    ["Сообщества","M11 12A5 5 0 1 0 11 2A5 5 0 1 0 11 12M2 20Q3 10 11 16Q19 10 20 20ZM2 5Q-1 9 3 12M20 5Q23 9 19 12"],
    ["Фото","M2 3H20V19H2ZM2 16L8 10L12 14L16 11L20 15M15 7H16"],
    ["Музыка","M8 17V5L20 2V14M8 17A3 3 0 1 1 2 17A3 3 0 1 1 8 17M20 14A3 3 0 1 1 14 14A3 3 0 1 1 20 14"],
    ["Видео","M1 3H21V19H1ZM9 7L15 11L9 15Z"],["Закладки","M4 2H18V21L11 16L4 21Z"]];
  menu.forEach(([s,p],i)=>{line(p,24,76+i*37,blue,1.5);text(s,56,92+i*37,14);});
  function info(y:number) {
    box(742,y,234,159,12,white);text("О сообществе",758,y+28,15,ink,true);
    text("Игровой бэкенд и SDK",758,y+56,14);text("для разработчиков игр",758,y+76,14);
    text("gamepush.com/ru",758,y+105,14,blue);
    box(758,y+119,202,28,8,"#f0f2f5");text("Подробнее",820,y+138,13,blue,true);
  }
  if(community && art.cover) {
    photo(art.cover,186,68,790,264,14);
    box(186,330,790,114,14,white);box(200,302,98,98,49,white);avatar(204,306,90);
    text("GamePush. Игровой бэкенд и SDK.",310,362,18,ink,true);
    text("Дистрибуция игр",310,386,18,ink,true);text("534 подписчика",310,412,14,grey);
    box(680,350,130,36,9,blue);text("Подписаться",698,373,14,white,true);
    box(820,350,137,36,9,"#eff2f6");text("Открыть сайт",840,373,14,blue,true);
    box(186,460,540,58,12,white);text("+   Предложить пост",380,495,15,blue,true);info(460);
  } else info(68);
  const top=community?534:68;
  box(186,top,540,community?92:H-top-18,12,white);
  box(202,top+14,74,30,9,"#f0f2f5");text("Посты",218,top+34,14,ink,true);
  text("Клипы",296,top+34,14,grey);text("Видео",376,top+34,14,grey);line(search,684,top+17,grey);
  if(community) {text("Публикации сообщества",205,top+73,14,grey);return;}
  avatar(202,132,44);text(title,258,150,14,ink,true);text("только что",258,169,13,grey);dots(686,148);
  ctx.drawImage(art.post,x,y,w,h);
  lines.forEach((s,i)=>text(s,x+18,y+h+27+21*i,15));
  const foot=y+h+cap+30;
  line(heart,x+19,foot,grey);line(chat,x+72,foot,grey);line(share,x+125,foot,grey);
  text("только что",x+w-90,foot+16,13,grey);
}
