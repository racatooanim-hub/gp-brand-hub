import { useEffect, useRef, useState } from "react";
import { clampDuration, type FormatItem, type Lang, type MotionConfig } from "@gp/core";
import { drawPost, type DrawArgs } from "./browser";

type Base = Omit<DrawArgs, "format" | "lang" | "scale" | "placeholders" | "time">;

interface Props {
  base: Base;
  formats: FormatItem[];
  lang: Lang;
  config: MotionConfig;
  ready: boolean;
}

/** Проигрыватель анимации: рисует кадры тем же движком, что и экспорт, с перемоткой по таймлайну. */
export function MotionPlayer({ base, formats, lang, config, ready }: Props) {
  const motion = base.data.motion;
  const duration = clampDuration(config, motion?.duration ?? config.duration.default);
  const [fmtId, setFmtId] = useState(formats[0]?.id);
  const format = formats.find((f) => f.id === fmtId) ?? formats[0];
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null);
  const started = useRef(performance.now());
  const frozen = useRef(0);

  // Часы: пока играем, время идёт по кругу
  useEffect(() => {
    if (!playing) return;
    started.current = performance.now() - frozen.current * 1000;
    let raf = 0;
    const tick = () => {
      const t = ((performance.now() - started.current) / 1000) % duration;
      frozen.current = t;
      setTime(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, duration]);

  // Рисуем текущий кадр. Размер небольшой: так воспроизведение идёт плавно.
  useEffect(() => {
    if (!ready || !canvas.current || !format) return;
    const scale = Math.min(1, 420 / (format.width ?? 1080), 520 / (format.height ?? 1080));
    drawPost(canvas.current, { ...base, format, lang, scale, placeholders: true, time: Math.min(time, duration), motionConfig: config });
  }, [ready, base, format, lang, time, duration, config]);

  if (!format) return null;
  return (
    <div className="motion-player">
      <div className="mp-top">
        <strong>Анимация</strong>
        <div className="chips seg">
          {formats.map((f) => (
            <button key={f.id} className={`chip ${f.id === format.id ? "on" : ""}`} onClick={() => setFmtId(f.id)}>{f.title}</button>
          ))}
        </div>
      </div>
      <canvas ref={canvas} role="img" aria-label="Предпросмотр анимации" />
      <div className="mp-bar">
        <button className="btn small" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Пауза" : "Играть"}>{playing ? "Пауза" : "Играть"}</button>
        <input
          type="range"
          min={0}
          max={duration}
          step={0.01}
          value={Math.min(time, duration)}
          aria-label="Время"
          onChange={(e) => {
            setPlaying(false);
            const t = Number(e.target.value);
            frozen.current = t;
            setTime(t);
          }}
        />
        <span className="muted mp-time">{time.toFixed(1)} / {duration.toFixed(1)} с</span>
      </div>
    </div>
  );
}

