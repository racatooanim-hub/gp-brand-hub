import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ffmpegArgs } from "./video";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const has = spawnSync(FFMPEG, ["-version"]).status === 0;

describe.skipIf(!has)("сборка видео из кадров (нужен ffmpeg)", () => {
  it("MP4, WebM и GIF собираются из JPEG-кадров нечётного размера", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gp-video-"));
    try {
      for (let i = 0; i < 12; i++) {
        const buf = await sharp({ create: { width: 201, height: 151, channels: 3, background: { r: 10 + i * 15, g: 180, b: 40 } } }).jpeg().toBuffer();
        fs.writeFileSync(path.join(dir, `${String(i).padStart(5, "0")}.jpg`), buf);
      }
      for (const kind of ["mp4", "webm", "gif"] as const) {
        const out = path.join(dir, `out.${kind}`);
        const r = spawnSync(FFMPEG, ffmpegArgs(dir, 12, { kind, width: 100, fps: 12 }, out));
        expect(r.status, String(r.stderr)).toBe(0);
        expect(fs.statSync(out).size).toBeGreaterThan(200);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
});
