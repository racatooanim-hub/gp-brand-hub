import sharp from "sharp";

/**
 * Удаление однотонного фона. Заливка идёт от краёв картинки по пикселям, близким к цвету фона,
 * поэтому полупрозрачные части самого объекта внутри не страдают. Край смягчается.
 */
export async function removeBackground(buf: Buffer, tolerance = 54): Promise<Buffer> {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const px = (x: number, y: number) => (y * W + x) * 4;

  // Цвет фона: медиана по рамке в 3 пикселя
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  const sample = (x: number, y: number) => {
    const i = px(x, y);
    rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]);
  };
  for (let t = 0; t < 3; t++) {
    for (let x = 0; x < W; x += 3) { sample(x, t); sample(x, H - 1 - t); }
    for (let y = 0; y < H; y += 3) { sample(t, y); sample(W - 1 - t, y); }
  }
  const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
  const [br, bg, bb] = [med(rs), med(gs), med(bs)];
  const dist = (i: number) => Math.hypot(data[i] - br, data[i + 1] - bg, data[i + 2] - bb);

  const bgMask = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  let head = 0, tail = 0;
  const push = (x: number, y: number) => {
    const k = y * W + x;
    if (bgMask[k] || dist(k * 4) > tolerance) return;
    bgMask[k] = 1;
    queue[tail++] = k;
  };
  for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
  for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
  while (head < tail) {
    const k = queue[head++];
    const x = k % W, y = (k / W) | 0;
    if (x > 0) push(x - 1, y);
    if (x < W - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < H - 1) push(x, y + 1);
  }

  const out = Buffer.from(data);
  const soft = tolerance * 1.7;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const i = k * 4;
      if (bgMask[k]) {
        out[i + 3] = 0;
        continue;
      }
      // Соседство с фоном: плавный край вместо ступенек
      let near = false;
      if (x > 0 && bgMask[k - 1]) near = true;
      else if (x < W - 1 && bgMask[k + 1]) near = true;
      else if (y > 0 && bgMask[k - W]) near = true;
      else if (y < H - 1 && bgMask[k + W]) near = true;
      if (near) {
        const d = dist(i);
        if (d < soft) out[i + 3] = Math.round(out[i + 3] * Math.max(0, (d - tolerance * 0.5) / (soft - tolerance * 0.5)));
      }
    }
  }
  return sharp(out, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}
