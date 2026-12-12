import { clampDuration, type FormatItem, type Lang, type MotionConfig } from "@gp/core";
import { api } from "../api";
import { canvasBlob, drawPost, type DrawArgs } from "./browser";

export type VideoKind = "mp4" | "webm" | "gif";

export const VIDEO_TYPES: Record<VideoKind, { label: string; hint: string }> = {
  mp4: { label: "MP4", hint: "H.264, 30 кадров/с, для соцсетей" },
  webm: { label: "WebM", hint: "VP9, 30 кадров/с, для сайта" },
  gif: { label: "GIF", hint: "облегчённый: до 540 px, 15 кадров/с" },
};

type Base = Omit<DrawArgs, "format" | "lang" | "scale" | "placeholders" | "time">;

// Уступаем браузеру через MessageChannel: setTimeout в фоновой вкладке тормозится до секунды на кадр
const channel = new MessageChannel();
const tick = () =>
  new Promise<void>((r) => {
    channel.port1.onmessage = () => r();
    channel.port2.postMessage(0);
  });

async function post(path: string, body: BodyInit, json = false): Promise<Response> {
  const res = await fetch(path, { method: "POST", body, headers: json ? { "content-type": "application/json" } : undefined });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Ошибка ${res.status}`);
  return res;
}

/** Рисует все кадры анимации, отдаёт их серверу и забирает готовые видеофайлы. */
async function encode(opts: {
  base: Base;
  format: FormatItem;
  lang: Lang;
  config: MotionConfig;
  scale: number;
  fps: number;
  outputs: { kind: VideoKind; width?: number; fps?: number }[];
  onFrame: (i: number, n: number) => void;
}): Promise<{ kind: VideoKind; blob: Blob }[]> {
  const { base, format, lang, config, scale, fps } = opts;
  const duration = clampDuration(config, base.data.motion?.duration ?? config.duration.default);
  const frames = Math.max(2, Math.round(duration * fps));
  const { id } = await (await post("/api/video/start", JSON.stringify({ frames }), true)).json();
  try {
    const canvas = document.createElement("canvas");
    let pending: Promise<unknown> = Promise.resolve();
    for (let i = 0; i < frames; i++) {
      opts.onFrame(i, frames);
      await tick();
      // Кадр i стоит в момент i/fps, поэтому последний кадр не повторяет первый и петля замыкается
      drawPost(canvas, { ...base, format, lang, scale, placeholders: false, time: i / fps, motionConfig: config });
      const blob = await canvasBlob(canvas, "image/jpeg", 0.93);
      // Отправка предыдущего кадра идёт, пока рисуется следующий
      await pending;
      pending = post(`/api/video/${id}/frame/${i}`, blob);
    }
    await pending;
    const { files } = (await (await post(`/api/video/${id}/finish`, JSON.stringify({ fps, outputs: opts.outputs }), true)).json()) as { files: { name: string; kind: VideoKind }[] };
    const out: { kind: VideoKind; blob: Blob }[] = [];
    for (const f of files) {
      const res = await fetch(`/api/video/${id}/file/${f.name}`);
      if (!res.ok) throw new Error("Не удалось забрать готовое видео");
      out.push({ kind: f.kind, blob: await res.blob() });
    }
    return out;
  } finally {
    fetch(`/api/video/${id}`, { method: "DELETE" }).catch(() => {});
  }
}

/** Видео для одного формата и языка. MP4 и WebM берут одни и те же кадры, GIF рисуется отдельно, поменьше. */
export async function renderVideos(opts: {
  base: Base;
  format: FormatItem;
  lang: Lang;
  config: MotionConfig;
  kinds: VideoKind[];
  onProgress: (text: string) => void;
}): Promise<{ kind: VideoKind; blob: Blob }[]> {
  const { format, kinds } = opts;
  const W = format.width ?? 1080;
  const out: { kind: VideoKind; blob: Blob }[] = [];
  const hq = kinds.filter((k) => k !== "gif");
  if (hq.length) {
    const scale = format.exportScale ?? 1;
    out.push(
      ...(await encode({ ...opts, scale, fps: 30, outputs: hq.map((kind) => ({ kind })), onFrame: (i, n) => opts.onProgress(`${hq.map((k) => k.toUpperCase()).join(" + ")}: кадр ${i + 1} из ${n}…`) })),
    );
  }
  if (kinds.includes("gif")) {
    const width = Math.min(540, W);
    out.push(
      ...(await encode({ ...opts, scale: width / W, fps: 15, outputs: [{ kind: "gif", width, fps: 15 }], onFrame: (i, n) => opts.onProgress(`GIF: кадр ${i + 1} из ${n}…`) })),
    );
  }
  return out;
}

export const videoStatus = () => api<{ ffmpeg: boolean }>("/api/video/status");
