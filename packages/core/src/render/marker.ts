export function paintMarker(ctx: any, x: number, baseline: number, width: number, size: number, lineHeight: number, openLeft: boolean, openRight: boolean) {
  ctx.save();
  ctx.translate(x, baseline);
  ctx.scale(size, size);
  const w = width / size;
  const h = Math.min(1.06, lineHeight / size - 0.06);
  const top = -0.27 - h / 2;
  const alpha = ctx.globalAlpha;
  let seed = 217 + Math.round(w * 10);
  const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const left = openLeft ? 0.27 : 0.13;
  const right = openRight ? 0.39 : 0.14;
  const yAt = (t: number, u: number) => top + h * t - 0.032 * u + 0.012 * Math.sin(u * 5 + t);
  ctx.fillStyle = "#1FDB01";
  // Один и тот же след щетины на каждом кадре и при любом масштабе.
  const stroke = (a: number, b: number, t: number, thickness: number, opacity: number) => {
    ctx.globalAlpha = alpha * opacity;
    const y = yAt(t, a / w), end = yAt(t, b / w);
    ctx.beginPath();
    ctx.moveTo(a, y);
    ctx.lineTo(b, end - thickness * 0.33);
    ctx.lineTo(b - (b - a) * 0.22, end + thickness * 0.2);
    ctx.lineTo(b - (b - a) * 0.05, end + thickness * 0.52);
    ctx.lineTo(a, y + thickness);
    ctx.closePath();
    ctx.fill();
  };
  ctx.beginPath();
  const steps = Math.ceil(w * 9);
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    ctx.lineTo(u * w - 0.02 + 0.10 * u, yAt(0, u) + noise() * 0.024);
  }
  for (let i = steps; i >= 0; i--) {
    const u = i / steps;
    ctx.lineTo(u * w - 0.08 + 0.10 * u, yAt(1, u) - noise() * 0.021);
  }
  ctx.closePath();
  ctx.fill();

  for (const side of [-1, 1]) {
    const edge = side === 1 ? w : 0;
    const reach = side === 1 ? right : left;
    for (let i = 0; i < 38; i++) {
      const t = 0.01 + i * 0.025;
      const slant = side === 1 ? 1 - t : t;
      const tuft = Math.sin(t * 31 + side) * 0.14 + Math.sin(t * 71) * 0.09;
      const length = reach * (0.25 + slant * 0.38 + tuft + noise() * 0.24);
      const start = edge - side * Math.min(w * 0.35, 0.18);
      stroke(start, edge + side * length, t, 0.042 + noise() * 0.018, 0.96);
      stroke(start, edge + side * (length + reach * noise() * 0.46), t, 0.011 + noise() * 0.014, 0.86);
    }
  }
  for (let i = 0; i < 24; i++) {
    const start = noise() * w * 0.85;
    stroke(start, Math.min(w, start + w * noise() * 0.55), (i % 2) + (noise() - 0.5) * 0.041, 0.012, 0.88);
  }
  for (let i = 0; i < 48; i++) {
    ctx.fillStyle = i % 3 ? "#10630A" : "#F2FFDD";
    const start = noise() * w;
    stroke(start, Math.min(w, start + 0.12 + noise() * w * 0.55), noise(), 0.005 + noise() * 0.015, 0.04 + noise() * 0.11);
  }
  ctx.restore();
}
