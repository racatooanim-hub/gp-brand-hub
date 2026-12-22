export function paintMarker(ctx: any, x: number, baseline: number, width: number, size: number, lineHeight: number, openLeft: boolean, openRight: boolean) {
  ctx.beginMarker?.();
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
  const tip = (t: number, reach: number) => ctx.lineTo(w + right * reach, yAt(t, 1));
  const heel = (t: number, reach: number) => ctx.lineTo(-left * reach, yAt(t, 0));
  ctx.moveTo(-left * 0.26, yAt(0, 0));
  ctx.lineTo(w * 0.37, yAt(0.012, 0.37));
  tip(0, 0.92);
  tip(0.19, 0.71);
  tip(0.24, 0.34);
  tip(0.25, 0.82);
  tip(0.59, 0.49);
  tip(0.61, 0.64);
  tip(0.79, 0.46);
  tip(0.82, 0.14);
  tip(0.83, 0.45);
  tip(1, 0.26);
  ctx.lineTo(w * 0.54, yAt(0.99, 0.54));
  heel(1, 0.83);
  heel(0.67, 0.62);
  heel(0.64, 0.27);
  heel(0.62, 0.73);
  heel(0.18, 0.38);
  heel(0.16, 0.49);
  ctx.closePath();
  ctx.fill();
  ctx.clip();
  for (let i = 0; i < 48; i++) {
    ctx.fillStyle = i % 3 ? "#10630A" : "#F2FFDD";
    const start = noise() * w;
    stroke(start, Math.min(w, start + 0.12 + noise() * w * 0.55), noise(), 0.005 + noise() * 0.015, 0.04 + noise() * 0.11);
  }
  ctx.restore();
  ctx.endMarker?.();
}
