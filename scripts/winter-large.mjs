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

export const largeDesigns = [["Ёлочные шары",ornaments],["Зимний лес",forest],["Морозные узоры",frost],["Шары по диагонали",p => ornaments(p,true)]]
  .map(([name,draw]) => [name, palette => group("scale(2)",draw(palette))]);
