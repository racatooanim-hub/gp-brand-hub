export function paintMarker(ctx: any, x: number, baseline: number, width: number, size: number, lineHeight: number) {
  ctx.save();
  ctx.translate(x, baseline);
  ctx.scale(size, size);
  const w = width / size;
  const h = Math.min(1.06, lineHeight / size - 0.06);
  const top = -0.27 - h / 2;
  const tilt = Math.min(0.036, w * 0.015);
  let seed = 217;
  const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const alpha = ctx.globalAlpha;
  ctx.fillStyle = "#1FDB01";
  // Один и тот же след щетины на каждом кадре и при любом масштабе.
  const strip = (l: number, r: number, y: number, thickness: number) => {
    ctx.beginPath();
    ctx.moveTo(l, y);
    ctx.lineTo(r, y - tilt);
    ctx.lineTo(r - thickness * 0.07, y - tilt + thickness);
    ctx.lineTo(l - thickness * 0.07, y + thickness);
    ctx.closePath();
    ctx.fill();
  };
  strip(-0.035, w + 0.10, top + 0.036, h - 0.035);
  for (let i = 0; i < 80; i++) {
    const t = i / 80;
    const inset = 0.065 * t;
    ctx.globalAlpha = alpha * (0.46 + noise() * 0.54);
    strip(-inset - noise() * 0.11, w + 0.07 - inset + noise() * 0.11, top + h * t, 0.012 + noise() * 0.022);
  }
  for (let i = 0; i < 54; i++) {
    ctx.fillStyle = i % 3 ? "#10630A" : "#F2FFDD";
    ctx.globalAlpha = alpha * (0.035 + noise() * 0.115);
    const start = noise() * w;
    strip(start, Math.min(w + 0.04, start + 0.12 + noise() * w * 0.55), top + noise() * h, 0.004 + noise() * 0.012);
  }
  ctx.restore();
}
