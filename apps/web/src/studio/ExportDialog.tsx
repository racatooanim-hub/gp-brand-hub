import { useEffect, useMemo, useRef, useState } from "react";
import { zipSync } from "fflate";
import { applicablePresets, checkPost, DEFAULT_MOTION, exportFileName, slugify, type FormatItem, type Issue, type Lang, type PostData, type Template } from "@gp/core";
import { CLOUD, STATIC, uploadExport } from "../api";
import { useToast } from "../toast";
import { canvasBlob, downloadBlob, drawPost, type DrawArgs } from "./browser";
import { renderVideos, videoStatus, VIDEO_TYPES, type VideoKind } from "./video";
import { useBrand } from "../context";

type Base = Omit<DrawArgs, "format" | "lang" | "scale" | "placeholders">;

interface Props {
  base: Base;
  template: Template;
  data: PostData;
  draftId: string | null;
  postName: string;
  allFormats: FormatItem[];
  initialFormats: string[];
  initialLangs: Lang[];
  onClose: () => void;
  onDone: () => void;
}

const TYPES = {
  png: { mime: "image/png", ext: "png", label: "PNG" },
  jpg: { mime: "image/jpeg", ext: "jpg", label: "JPG" },
  webp: { mime: "image/webp", ext: "webp", label: "WebP" },
} as const;

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export function ExportDialog(p: Props) {
  const toast = useToast();
  const [formats, setFormats] = useState<string[]>(p.initialFormats);
  const [langs, setLangs] = useState<Lang[]>(p.initialLangs);
  const [type, setType] = useState<keyof typeof TYPES>("png");
  const [x2, setX2] = useState(false);
  const [issues, setIssues] = useState<{ key: string; label: string; issue: Issue }[]>([]);
  const [checking, setChecking] = useState(false);
  const [working, setWorking] = useState("");
  const [done, setDone] = useState<{ saved: boolean; files: number } | null>(null);
  const runId = useRef(0);
  const brandCtx = useBrand();
  const motionCfg = brandCtx.motion ?? DEFAULT_MOTION;
  const motionIds = applicablePresets(p.template, motionCfg).map((m) => m.id) as string[];
  // В веб-версии видео не собрать (нужен ffmpeg на сервере): экспортируем только картинки
  const hasMotion = !STATIC && !CLOUD && (p.data.motion?.presets ?? []).some((id) => motionIds.includes(id));
  const [videoKinds, setVideoKinds] = useState<VideoKind[]>([]);
  const [ffmpeg, setFfmpeg] = useState<boolean | null>(null);
  useEffect(() => {
    if (hasMotion) videoStatus().then((s) => setFfmpeg(s.ffmpeg)).catch(() => setFfmpeg(false));
  }, [hasMotion]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && !working && p.onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [working, p.onClose]);

  const picked = useMemo(() => p.allFormats.filter((f) => formats.includes(f.id)), [p.allFormats, formats]);
  const count = picked.length * langs.length;
  const videoCount = hasMotion ? count * videoKinds.length : 0;

  // Проверка перед экспортом: быстро рисуем уменьшенные копии и собираем замечания движка
  const sig = JSON.stringify([formats, langs]);
  useEffect(() => {
    const id = ++runId.current;
    setChecking(true);
    (async () => {
      const found: { key: string; label: string; issue: Issue }[] = [];
      for (const issue of checkPost(p.template, p.data, langs, p.base.assets)) {
        found.push({ key: `data:${issue.code}:${issue.field}:${issue.message}`, label: "Данные", issue });
      }
      const canvas = document.createElement("canvas");
      for (const f of picked) {
        for (const lang of langs) {
          await tick();
          if (runId.current !== id) return;
          const res = drawPost(canvas, { ...p.base, format: f, lang, scale: 0.3 });
          for (const issue of res.issues) found.push({ key: `${f.id}:${lang}:${issue.code}:${issue.message}`, label: `${f.title} · ${lang.toUpperCase()}`, issue });
        }
      }
      if (runId.current === id) {
        setIssues(found);
        setChecking(false);
      }
    })();
    return () => {
      runId.current++;
    };
  }, [sig]);

  const grouped = useMemo(() => {
    const m = new Map<string, { issue: Issue; where: string[] }>();
    for (const i of issues) {
      const k = `${i.issue.severity}|${i.issue.message}`;
      const e = m.get(k) ?? { issue: i.issue, where: [] };
      if (!e.where.includes(i.label)) e.where.push(i.label);
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => (a.issue.severity === b.issue.severity ? 0 : a.issue.severity === "error" ? -1 : 1));
  }, [issues]);
  const errors = grouped.filter((g) => g.issue.severity === "error").length;

  const toggle = <T,>(list: T[], v: T, set: (l: T[]) => void) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function run() {
    setWorking("Рисую картинки…");
    try {
      const T = TYPES[type];
      const files: { name: string; blob: Blob }[] = [];
      const fileMeta: Record<string, { format: string; lang: string }> = {};
      const canvas = document.createElement("canvas");
      let n = 0;
      for (const f of picked) {
        for (const lang of langs) {
          n++;
          setWorking(`Рисую ${n} из ${count}…`);
          await tick();
          const scale = (f.exportScale ?? 1) * (x2 ? 2 : 1);
          drawPost(canvas, { ...p.base, format: f, lang, scale, placeholders: false });
          // JPG не умеет прозрачность: фон поста и так сплошной, поэтому артефактов не будет
          const blob = await canvasBlob(canvas, T.mime, type === "png" ? undefined : 0.92);
          const name = exportFileName(p.postName, f.id, lang, scale, T.ext);
          files.push({ name, blob });
          fileMeta[name] = { format: f.id, lang };
        }
      }

      if (hasMotion && videoKinds.length) {
        let v = 0;
        for (const f of picked) {
          for (const lang of langs) {
            v++;
            const label = `Видео ${v} из ${count} · ${f.title} ${lang.toUpperCase()}`;
            const made = await renderVideos({
              base: p.base,
              format: f,
              lang,
              config: motionCfg,
              kinds: videoKinds,
              onProgress: (t) => setWorking(`${label}. ${t}`),
            });
            for (const m of made) {
              const name = exportFileName(p.postName, f.id, lang, 1, m.kind);
              files.push({ name, blob: m.blob });
              fileMeta[name] = { format: f.id, lang };
            }
          }
        }
      }

      setWorking("Сохраняю в историю…");
      let saved = false;
      try {
        await uploadExport({ draftId: p.draftId, name: p.postName, templateId: p.template.id, data: p.data, fileMeta }, files);
        saved = true;
      } catch (e) {
        toast(`Файлы готовы, но в историю на сервере не сохранились: ${(e as Error).message}`, "error");
      }

      if (files.length === 1) {
        downloadBlob(files[0].blob, files[0].name);
      } else {
        const entries: Record<string, Uint8Array> = {};
        for (const f of files) entries[f.name] = new Uint8Array(await f.blob.arrayBuffer());
        const zip = zipSync(entries, { level: 0 });
        downloadBlob(new Blob([zip as BlobPart], { type: "application/zip" }), `${slugify(p.postName)}.zip`);
      }
      setDone({ saved, files: files.length });
      p.onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setWorking("");
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !working && p.onClose()}>
      <div className="modal export" role="dialog" aria-label="Экспорт">
        <header>
          <h3>Экспорт поста</h3>
          <button className="btn ghost" disabled={!!working} onClick={p.onClose}>Закрыть</button>
        </header>

        <div className="field">
          <span>Форматы</span>
          <div className="chips">
            {p.allFormats.map((f) => (
              <button key={f.id} className={`chip ${formats.includes(f.id) ? "on" : ""}`} onClick={() => toggle(formats, f.id, setFormats)}>
                {f.title}<small>{f.width}×{f.height}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="row wrap" style={{ gap: 24 }}>
          {!p.template.profileLogo && <div className="field">
            <span>Языки</span>
            <div className="chips">
              {(["ru", "en"] as Lang[]).map((l) => (
                <button key={l} className={`chip ${langs.includes(l) ? "on" : ""}`} onClick={() => toggle(langs, l, setLangs)}>{l.toUpperCase()}</button>
              ))}
            </div>
          </div>}
          <div className="field">
            <span>Тип файла</span>
            <div className="chips">
              {(Object.keys(TYPES) as (keyof typeof TYPES)[]).map((t) => (
                <button key={t} className={`chip ${type === t ? "on" : ""}`} onClick={() => setType(t)}>{TYPES[t].label}</button>
              ))}
            </div>
          </div>
          <div className="field">
            <span>Размер</span>
            <div className="chips">
              <button className={`chip ${!x2 ? "on" : ""}`} onClick={() => setX2(false)}>@1x</button>
              <button className={`chip ${x2 ? "on" : ""}`} onClick={() => setX2(true)}>@2x</button>
            </div>
          </div>
        </div>

        {hasMotion && (
          <div className="field">
            <span>Видео из анимации</span>
            <div className="chips">
              {(Object.keys(VIDEO_TYPES) as VideoKind[]).map((k) => (
                <button key={k} className={`chip ${videoKinds.includes(k) ? "on" : ""}`} title={VIDEO_TYPES[k].hint} onClick={() => toggle(videoKinds, k, setVideoKinds)}>
                  {VIDEO_TYPES[k].label}
                </button>
              ))}
            </div>
            {ffmpeg === false ? (
              <small className="form-error">На сервере не найден ffmpeg, видео не соберётся. Установите ffmpeg или укажите путь в FFMPEG_PATH в .env.</small>
            ) : (
              <small className="muted">Картинки (PNG, JPG, WebP) остаются статичными, в итоговом виде, их можно использовать как обложку. Видео рисуется кадр за кадром и занимает около минуты на формат.</small>
            )}
          </div>
        )}

        <div className="check-box">
          <strong>Проверка перед экспортом</strong>
          {checking ? (
            <p className="muted">Проверяю…</p>
          ) : grouped.length === 0 ? (
            <p className="ok-text">Замечаний нет.</p>
          ) : (
            <ul className="issues">
              {grouped.map((g, i) => (
                <li key={i} className={g.issue.severity}>
                  <span className={`badge ${g.issue.severity === "error" ? "bad" : "warn"}`}>{g.issue.severity === "error" ? "Ошибка" : "Замечание"}</span>
                  <div>
                    {g.issue.message}
                    <small className="muted"> {g.where.join(", ")}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!checking && grouped.length > 0 && <p className="muted">Замечания не блокируют экспорт: решение за вами.</p>}
        </div>

        <footer>
          <span className="muted">
            {done ? `Готово: ${done.files} файл(ов)${done.saved ? ", добавлено в историю" : ""}.` : `Файлов: ${count + videoCount}`}
          </span>
          <button className={`btn ${errors ? "" : "primary"}`} disabled={!count || !!working || checking || (videoKinds.length > 0 && hasMotion && ffmpeg === false)} onClick={run}>
            {working || (errors ? "Всё равно экспортировать" : count + videoCount > 1 ? "Скачать ZIP" : "Скачать")}
          </button>
        </footer>
      </div>
    </div>
  );
}
