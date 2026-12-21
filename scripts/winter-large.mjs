const path = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const wire = (d, color, w=4) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x,y,r,fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const group = (t,body) => `<g transform="${t}">${body}</g>`;
const green = "#1FDB01";
const star = (x,y,r) => group(`translate(${x} ${y}) scale(${r/100})`,
  path("M0 -100Q10 -10 100 0Q10 10 0 100Q-10 10 -100 0Q-10 -10 0 -100Z",green));

function ornaments({tones:[a,b,c],wire:w}) {
  const ball = (x,y,r,angle,fill,shade) => wire(`M${x} -5V${y-r}`,w)
    + group(`translate(${x} ${y}) scale(${r/360})`,
      '<rect x="-62" y="-415" width="124" height="80" rx="22" fill="'+shade+'"/>'
      + dot(0,0,360,fill)
      + group(`rotate(${angle})`,path("M-360 0A360 360 0 0 0 360 0Q0 254 -360 0Z",shade)
        + wire("M-355 -60Q0 188 355 -60",w,3.5)));
  return ball(144,490,348,34,c,b) + ball(840,774,424,-36,b,a)
    + star(108,565,52) + star(913,478,61) + dot(977,412,12,green);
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
  return crystal(162,290,1.12,15,c)+crystal(820,731,1.18,-15,b)
    +wire("M-6 622H69Q162 622 162 548Q162 510 104 510Q70 510 70 461V394Q70 350 116 350Q162 350 162 290M820 731V703Q820 641 895 641Q945 641 945 586V372Q945 287 1030 287H1030",w)
    +dot(70,455,12,green)+dot(945,546,12,green)+dot(162,290,19,green)+dot(820,731,19,green)+star(827,180,48)+star(226,834,60);
}

export const largeDesigns = [["Ёлочные шары",ornaments],["Зимний лес",forest],["Морозные узоры",frost]]
  .map(([name,draw]) => [name, palette => group("scale(2)",draw(palette))]);
