const path = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const wire = (d, color, w=4) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x,y,r,fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const group = (t,body) => `<g transform="${t}">${body}</g>`;
const green = "#1FDB01";
const star = (x,y,r) => group(`translate(${x} ${y}) scale(${r/100})`,
  path("M0 -100Q10 -10 100 0Q10 10 0 100Q-10 10 -100 0Q-10 -10 0 -100Z",green));

const phi = (Math.sqrt(5) - 1) / 2;
const g = n => 1024 * phi ** n;

function ornaments({tones:[a,b,c],wire:w,leftBall}, separate = false) {
  const ball = (x,y,r,angle,fill,shade) => wire(`M${x} -5V${y-r}`,w)
    + group(`translate(${x} ${y}) scale(${r/360})`,
      '<rect x="-62" y="-415" width="124" height="80" rx="22" fill="'+shade+'"/>'
      + dot(0,0,360,fill)
      + group(`rotate(${angle})`,path("M-360 0A360 360 0 0 0 360 0Q0 254 -360 0Z",shade)
        + wire("M-355 -60Q0 188 355 -60",w,3.5)));
  if (!separate) return ball(144,490,348,34,leftBall?.fill ?? c,leftBall?.shade ?? b) + ball(840,774,424,-36,b,a)
    + star(108,565,52) + star(913,478,61) + dot(977,412,12,green);
  return ball(g(3),g(2),g(1)/2,34,b,a)
    + ball(1024-g(4),g(1),g(2)/2,-36,c,b)
    + star(g(4),g(2),47) + star(1024-g(4),g(1),34);
}

function forest({tones:[a,b,c],wire:w}) {
  const fir = (x,y,k,fill) => group(`translate(${x} ${y}) scale(${k})`,
    path("M-34 25Q0 -25 34 25L204 278Q233 322 181 322H122L277 549Q309 596 254 596H178L354 862Q390 916 327 916H-327Q-390 916 -354 862L-178 596H-254Q-309 596 -277 549L-122 322H-181Q-233 322 -204 278Z",fill));
  return fir(860,142,1.12,b)+fir(97,250,1.03,a)+fir(460,552,0.84,c)
    +wire("M-5 477H115Q195 477 195 557V657Q195 746 284 746H767Q860 746 860 653V564Q860 510 914 510H1030",w)
    +dot(132,479,14,green)+dot(896,512,14,green)+star(860,90,42);
}

function frost({tones:[a,b,c],wire:w}) {
  const crystal = (x,y,k,angle,color) => group(`translate(${x} ${y}) rotate(${angle}) scale(${k})`,
    Array.from({length:6},(_,i)=>group("rotate("+60*i+")",
      wire("M0 0V-420M-125 -328L0 -203L125 -328M-78 -406L0 -328L78 -406",color,44))).join(""));
  const large = 1024-g(3), small = 1024-g(4);
  return crystal(large,large,g(2)/442,15,b)
    + crystal(small,g(4),g(4)/442,-15,c)
    + wire(`M-5 ${g(4)}H204Q242 ${g(4)} 242 112Q242 74 280 74H588Q626 74 626 112Q626 ${g(4)} 664 ${g(4)}H${small}Q948 ${g(4)} 948 224V536Q948 604 880 604H850Q${large} 604 ${large} 672V${large}H504Q458 ${large} 458 828Q458 ${small} 412 ${small}H-5`,w)
    + dot(948,g(2),12,green)
    + dot(large,large,18,green) + dot(small,g(4),13,green)
    + star(g(3),1024-g(4),38) + star(g(5),g(4),23);
}

function rooftops({tones:[a,b,c],wire:w,base}) {
  const snow = base === "#111311" ? "#414841" : "#ffffff";
  const frost = base === "#111311" ? "#343b35" : "#f9faf7";
  const gable = (x,y,k,fill,cap) => group(`translate(${x} ${y}) scale(${k})`,
    path("M-320 300L-32 26Q0 -4 32 26L320 300V990H-320Z",fill)
    +path("M-344 278L-45 0Q0 -42 45 0L344 278C382 313 342 358 305 323L209 235C171 200 171 254 137 222C108 194 147 176 108 140L24 63Q0 41 -24 63L-300 319C-344 360 -384 315 -344 278Z",cap));
  return gable(886,353,1.27,b,frost)+gable(60,490,1.12,c,frost)
    +gable(410.82,590,.94,a,snow)
    +wire("M-8 570C240 758 675 806 1032 478",w)
    +dot(95.87,634.82,13,green)+star(410.82,717.01,42)+dot(847.85,611.97,13,green)
    +star(886,266,34)+dot(757,303,9,w)+dot(310,411,9,w);
}

function chimney({tones:[a,b,c],wire:w,base}) {
  const snow = base === "#111311" ? "#424942" : "#ffffff";
  return dot(846,363,272,a)
    +wire("M1060 241H764Q722 241 722 283T680 325H440Q366 325 366 399V578",w)
    +star(722,283,41)+dot(524,325,12,green)
    +path("M280 519Q280 491 308 491H424Q452 491 452 519V800H280Z",c)
    +path("M257 498C257 451 314 459 349 448C388 435 475 446 475 493Q475 521 445 521H406C378 521 390 563 364 563C338 563 354 521 322 521H280Q257 521 257 498Z",snow)
    +path("M-60 1054L666 395Q700 364 734 395L1100 728V1120H-60Z",b)
    +path("M700 395L1100 750V1120H700Z",c)
    +path("M-72 1020L643 371Q700 319 757 371L1080 665V785L735 472Q700 440 665 472L564 564C516 608 566 659 520 682C483 701 483 637 441 675L-72 1140Z",snow)
    +wire("M-24 1025L659 405Q700 368 741 405L1052 688",base === "#111311" ? "#626d62" : w)
    +dot(700,386.5,13,green)
    +dot(700,696,91,base)+dot(700,696,62,a)
    +wire("M700 696V1050",w)+dot(700,696,16,green);
}

export const largeDesigns = [
  ["Ёлочные шары",ornaments],["Зимний лес",forest],["Морозные узоры",frost],["Шары по диагонали",p => ornaments(p,true)],
  ["Гирлянда над крышами",rooftops],["Лунная мансарда",chimney],
]
  .map(([name,draw]) => [name, palette => group("scale(2)",draw(palette))]);
