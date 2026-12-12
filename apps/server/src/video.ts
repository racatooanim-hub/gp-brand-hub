import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { Hono } from "hono";
import { DIRS, MIME, safeJoin } from "./config";

/**
 * Сборка видео из кадров. Браузер рисует кадры анимации (тот же движок, что для картинок) и по одному
 * присылает их сюда JPEG-файлами, а ffmpeg собирает MP4, WebM и GIF. Временные файлы лежат в data/tmp/video.
 */
export const video = new Hono();

const TMP = path.join(DIRS.data, "tmp", "video");
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const MAX_FRAMES = 600;

type Kind = "mp4" | "webm" | "gif";
interface Output {
  kind: Kind;
  /** Для GIF: ширина в пикселях, высота по пропорциям */
  width?: number;
  fps?: number;
}

function run(args: string[]): Promise<{ code: number; log: string }> {
  return new Promise((resolve) => {
    const p = spawn(FFMPEG, args, { windowsHide: true });
    let log = "";
    p.stderr.on("data", (d) => (log = (log + d.toString()).slice(-4000)));
    p.on("error", (e) => resolve({ code: -1, log: String(e.message) }));
    p.on("close", (code) => resolve({ code: code ?? -1, log }));
  });
}

let ffmpegOk: Promise<boolean> | null = null;
function hasFfmpeg(): Promise<boolean> {
  ffmpegOk ??= run(["-version"]).then((r) => r.code === 0);
  return ffmpegOk;
}

/** Аргументы ffmpeg для одного формата. Кадры лежат в frames/%05d.jpg */
export function ffmpegArgs(dir: string, fps: number, out: Output, outFile: string): string[] {
  const input = ["-y", "-hide_banner", "-loglevel", "error", "-framerate", String(fps), "-start_number", "0", "-i", path.join(dir, "%05d.jpg")];
  // Чётные размеры нужны H.264 и VP9 с yuv420p
  // JPEG-кадры идут в полном диапазоне яркости, видео нужен «телевизионный», иначе плееры показывают его контрастнее
  const even = "scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=pc:out_range=tv";
  if (out.kind === "mp4") {
    return [...input, "-vf", `${even},format=yuv420p`, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-movflags", "+faststart", outFile];
  }
  if (out.kind === "webm") {
    return [...input, "-vf", `${even},format=yuv420p`, "-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0", "-deadline", "good", "-cpu-used", "4", "-row-mt", "1", outFile];
  }
  const gifFps = Math.max(5, Math.min(30, Math.round(out.fps ?? 15)));
  const w = Math.max(64, Math.min(1080, Math.round(out.width ?? 540)));
  const filter = `fps=${gifFps},scale=${w}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`;
  return [...input, "-filter_complex", filter, "-loop", "0", outFile];
}

const dirOf = (id: string) => (/^[a-z0-9]{6,40}$/i.test(id) ? safeJoin(TMP, id) : null);

video.get("/status", async (c) => c.json({ ffmpeg: await hasFfmpeg() }));

video.post("/start", async (c) => {
  if (!(await hasFfmpeg())) return c.json({ error: "На сервере не найден ffmpeg. Установите его или укажите путь в FFMPEG_PATH в файле .env." }, 503);
  const b = await c.req.json<{ frames?: number }>().catch(() => ({}) as { frames?: number });
  if (!b.frames || b.frames < 2 || b.frames > MAX_FRAMES) return c.json({ error: `Число кадров должно быть от 2 до ${MAX_FRAMES}` }, 400);
  const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  await fs.promises.mkdir(path.join(TMP, id), { recursive: true });
  return c.json({ id });
});

video.post("/:id/frame/:n", async (c) => {
  const dir = dirOf(c.req.param("id"));
  const n = Number(c.req.param("n"));
  if (!dir || !Number.isInteger(n) || n < 0 || n >= MAX_FRAMES) return c.json({ error: "Неверный кадр" }, 400);
  const buf = Buffer.from(await c.req.arrayBuffer());
  if (buf.length < 100) return c.json({ error: "Пустой кадр" }, 400);
  await fs.promises.writeFile(path.join(dir, `${String(n).padStart(5, "0")}.jpg`), buf);
  return c.json({ ok: true });
});

video.post("/:id/finish", async (c) => {
  const dir = dirOf(c.req.param("id"));
  if (!dir) return c.json({ error: "Неверный номер задания" }, 400);
  const body = await c.req.json<{ fps?: number; outputs?: Output[] }>().catch(() => ({}) as { fps?: number; outputs?: Output[] });
  const fps = Math.max(1, Math.min(60, Math.round(body.fps ?? 30)));
  const outputs = (body.outputs ?? []).filter((o) => o && ["mp4", "webm", "gif"].includes(o.kind));
  if (!outputs.length) return c.json({ error: "Не выбран формат видео" }, 400);
  const files: { name: string; kind: Kind; size: number }[] = [];
  for (const o of outputs) {
    const name = `out.${o.kind}`;
    const r = await run(ffmpegArgs(dir, fps, o, path.join(dir, name)));
    if (r.code !== 0) return c.json({ error: `ffmpeg не собрал ${o.kind.toUpperCase()}: ${r.log.trim().split("\n").pop() ?? "неизвестная ошибка"}` }, 500);
    const st = await fs.promises.stat(path.join(dir, name));
    files.push({ name, kind: o.kind, size: st.size });
  }
  return c.json({ files });
});

video.get("/:id/file/:name", async (c) => {
  const dir = dirOf(c.req.param("id"));
  const name = c.req.param("name");
  if (!dir || !/^out\.(mp4|webm|gif)$/.test(name)) return c.json({ error: "Файл не найден" }, 404);
  try {
    const buf = await fs.promises.readFile(path.join(dir, name));
    return c.body(buf, 200, { "Content-Type": MIME[path.extname(name)] ?? "application/octet-stream" });
  } catch {
    return c.json({ error: "Файл не найден" }, 404);
  }
});

video.delete("/:id", async (c) => {
  const dir = dirOf(c.req.param("id"));
  if (dir) await fs.promises.rm(dir, { recursive: true, force: true });
  return c.json({ ok: true });
});

/** Старые временные задания (больше часа) удаляем при запуске. */
export async function cleanVideoTmp(): Promise<void> {
  try {
    for (const e of await fs.promises.readdir(TMP)) {
      const full = path.join(TMP, e);
      const st = await fs.promises.stat(full);
      if (Date.now() - st.mtimeMs > 3600_000) await fs.promises.rm(full, { recursive: true, force: true });
    }
  } catch {
    /* папки ещё нет */
  }
}
