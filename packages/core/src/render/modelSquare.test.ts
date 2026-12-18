import { createCanvas } from "@napi-rs/canvas";
import { expect, it } from "vitest";
import { modelSquare, opaqueBounds } from "./paint";

const env = { createCanvas: (w: number, h: number) => createCanvas(w, h) };

it("модели на разном удалении от края центрируются и сохраняют пропорции", () => {
  for (const [x, y, w, h] of [[11, 37, 160, 80], [182, 128, 160, 80], [50, 20, 80, 160]]) {
    const img = createCanvas(400, 250);
    const ctx = img.getContext("2d");
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 0.08;
    ctx.fillRect(0, 0, 2, 2);
    const square = modelSquare(env, img);
    expect([square.width, square.height]).toEqual([2048, 2048]);
    const b = opaqueBounds(env, square)!;
    expect(Math.abs(b.x + b.w / 2 - 1024)).toBeLessThan(6);
    expect(Math.abs(b.y + b.h / 2 - 1024)).toBeLessThan(6);
    expect(Math.abs(b.w / b.h - w / h)).toBeLessThan(0.03);
    expect(Math.max(b.w, b.h)).toBeGreaterThan(2000);
  }
});
