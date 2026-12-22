import type { Rect } from "./paint";
import type { AssetRef } from "./types";

type Cut = { side: -1 | 1; start: number; end: number };
export type FrameCuts = { x?: Cut; y?: Cut };

// Прямой срез даёт длинную полосу одинаковой ширины на соседних строках.
// Ищем на границе силуэта, включая модели с добавленными прозрачными полями.
export function frameCuts(pixels: ArrayLike<number>, w: number, h: number): FrameCuts {
  const rows = new Uint32Array(h), cols = new Uint32Array(w);
  for (let i = 0; i < w*h; i++) {
    if (pixels[4*i+3] < 64) continue;
    rows[Math.floor(i/w)]++;
    cols[i%w]++;
  }
  const first = (a: Uint32Array) => a.findIndex(n => n >= 2);
  const last = (a: Uint32Array) => a.length - 1 - first(a.slice().reverse());
  const l = first(cols), r = last(cols), t = first(rows), b = last(rows);
  if (l < 0 || r-l < 10 || b-t < 10) return {};
  function cut(vertical: boolean, counts: Uint32Array, low: number, high: number, from: number, to: number) {
    const scan = (side: -1 | 1): Cut | undefined => {
      const p = side < 0 ? low : high;
      if (counts[p] < (to-from)*0.1 || Math.abs(counts[p]-counts[p-side*2]) > Math.max(4,counts[p]*0.05)) return;
      let start = to, end = from;
      for (let i=from; i<=to; i++) {
        if (pixels[4*(vertical ? i*w+p : p*w+i)+3] < 64) continue;
        start = Math.min(start,i);
        end = i;
      }
      return { side, start:(start-from)/(to-from), end:(end-from)/(to-from) };
    };
    const a = scan(-1), z = scan(1);
    // Две противоположные прямые стороны характерны для целой прямоугольной рамки.
    return a && z ? undefined : a ?? z;
  }
  return {x:cut(true,cols,l,r,t,b), y:cut(false,rows,t,b,l,r)};
}

export function fitFrame(W:number, H:number, aspect:number, cuts:FrameCuts, ref:AssetRef, bottom:boolean, slot?:Rect) {
  const wide = W > H;
  const split = wide && cuts.x && Math.abs(ref.rotate ?? 0) <= 20;
  // В вертикальных макетах заполняем высоту зоны фото с симметричным вылетом по бокам.
  const story = H/W >= 1.5;
  const vertical = !slot && H > W;
  const area = slot ?? {
    w: W * (split ? 0.49 : wide ? 0.62 : story ? 1.56 : vertical ? 1.26 : 1),
    h: H * (split ? 0.87 : wide ? 0.59 : story ? 0.60 : vertical ? 0.68 : 0.64),
  };
  const angle = (ref.rotate ?? 0)*Math.PI/180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const flipY = !!cuts.y && (cuts.y.side > 0) === bottom;
  const sx = ref.flip ? -1 : 1, sy = flipY ? -1 : 1;
  const k = slot ? 1 : ref.scale || 1;
  const h = Math.min(area.w/aspect,area.h)*k;
  const w = h*aspect;
  let cx = slot ? slot.x+slot.w/2 : W/2 + (ref.dx ?? 0)*area.w;
  let cy = slot ? slot.y+slot.h/2 : (bottom ? area.h/2 : H-area.h/2) + (ref.dy ?? 0)*area.h;
  // Проецируем оба конца среза. Даже при повороте весь срез должен уйти за край.
  const pin = (side:number, a:number, b:number, length:number) =>
    side < 0 ? -Math.max(a,b)-2 : length-Math.min(a,b)+2;
  for (const [axis,cut] of [cuts.x,cuts.y].entries()) {
    if (!cut) continue;
    const project = (v:number) => {
      const x = sx*w*(axis ? v-0.5 : cut.side/2);
      const y = sy*h*(axis ? cut.side/2 : v-0.5);
      return [cos*x-sin*y,sin*x+cos*y];
    };
    const a = project(cut.start), b = project(cut.end);
    const horizontal = Math.abs(cos) >= Math.abs(sin) ? !axis : !!axis;
    if (horizontal) {
      const side = cut.side*(axis ? -sy*sin : sx*cos);
      const edge = pin(side,a[0],b[0],W);
      // Срез может выйти за холст, но не внутрь него.
      cx = vertical && w > W ? (side < 0 ? Math.min(cx,edge) : Math.max(cx,edge)) : edge;
    }
    else cy = pin(cut.side*(axis ? sy*cos : sx*sin),a[1],b[1],H);
  }
  return {rect:{x:cx-w/2,y:cy-h/2,w,h},flipY};
}
