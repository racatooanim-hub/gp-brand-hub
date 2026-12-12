import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ASSET_CATEGORIES, type AssetMeta } from "@gp/core";
import { STATIC, assetUrl, fetchAssets } from "../api";
import { useLive } from "../live";
import { GenerateModal } from "../components/GenerateModal";
import { useToast } from "../toast";

interface Props {
  title: string;
  /** null: любая категория (для референсов) */
  category: string | null;
  /** id форматов, выбранных в студии: по ним предлагаем подходящие ассеты */
  formatIds: string[];
  value: string | null;
  onPick: (id: string | null) => void;
  onClose: () => void;
}

/** Выбор ассета из библиотеки. Архив не показываем. */
export function AssetPicker({ title, category, formatIds, value, onPick, onClose }: Props) {
  const { data: assets, error } = useLive("assets", fetchAssets);
  const [onlyFit, setOnlyFit] = useState(true);
  const [q, setQ] = useState("");

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);

  const { list, hiddenByFormat } = useMemo(() => {
    const inCat = (assets ?? []).filter((a) => !category || a.category === category);
    const active = inCat.filter((a) => a.status !== "archived");
    const text = q.trim().toLowerCase();
    const matchText = (a: AssetMeta) => !text || a.name.toLowerCase().includes(text);
    const fits = (a: AssetMeta) => !formatIds.length || !a.formats.length || a.formats.some((f) => formatIds.includes(f));
    const byText = active.filter(matchText);
    return {
      list: onlyFit ? byText.filter(fits) : byText,
      hiddenByFormat: byText.length - byText.filter(fits).length,
    };
  }, [assets, category, formatIds, onlyFit, q]);

  const catLabel = category ? ASSET_CATEGORIES.find((c) => c.id === category)?.label ?? category : "все категории";
  const [generating, setGenerating] = useState(false);
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  /** Свой файл: кладём в библиотеку в категорию этого поля и сразу выбираем */
  async function uploadOwn(file: File) {
    if (!category) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("files", file);
      fd.append("category", category);
      const res = await fetch("/api/assets", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      const made = body.created?.[0];
      if (made?.id) {
        toast(`«${made.name}» добавлен в библиотеку, категория «${catLabel}»`);
        onPick(made.id);
      } else toast(body.failed?.[0]?.error ?? body.error ?? "Не удалось загрузить файл", "error");
    } catch {
      toast("Нет связи с сервером", "error");
    } finally {
      setUploading(false);
    }
  }

  // Рисуем поверх всей страницы: у боковой панели студии есть эффекты, из-за которых fixed-окно сжималось до её ширины
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal picker" role="dialog" aria-label={title}>
        <header>
          <h3>{title}</h3>
          <button className="btn ghost" onClick={onClose}>Закрыть</button>
        </header>
        <div className="row wrap">
          <input className="search" placeholder={`Поиск по категории «${catLabel}»`} value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="switch">
            <input type="checkbox" checked={onlyFit} onChange={(e) => setOnlyFit(e.target.checked)} />
            <span>Только подходящие по формату</span>
          </label>
          <button className="btn ghost" onClick={() => onPick(null)}>Убрать выбор</button>
          {category && (
            <>
              <button className="btn" disabled={uploading} onClick={() => fileRef.current?.click()}>{uploading ? "Загружаю…" : "Загрузить свой файл"}</button>
              <input ref={fileRef} type="file" hidden accept="image/*,.svg" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadOwn(f); e.target.value = ""; }} />
              {!STATIC && <button className="btn" onClick={() => setGenerating(true)}>Сгенерировать новый</button>}
            </>
          )}
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="picker-grid">
          {list.map((a) => (
            <button key={a.id} className={`asset-card ${a.id === value ? "picked" : ""}`} onClick={() => onPick(a.id)} title={a.name}>
              <div className={`thumb ${a.hasAlpha ? "alpha" : ""}`}>
                <img src={assetUrl(a.id)} alt={a.name} loading="lazy" />
              </div>
              <div className="asset-info">
                <strong>{a.name}</strong>
                <span className="muted">{a.width}×{a.height}</span>
              </div>
            </button>
          ))}
        </div>
        {assets && list.length === 0 && (
          <div className="placeholder">
            В категории «{catLabel}» нет ассетов{onlyFit && hiddenByFormat > 0 ? `, подходящих по формату (скрыто: ${hiddenByFormat})` : ""}.
            <div className="row" style={{ marginTop: 12, justifyContent: "center" }}>
              {category && <button className="btn primary" onClick={() => fileRef.current?.click()}>Загрузить свой файл</button>}
              <a className="btn" href="#/assets" target="_blank" rel="noreferrer">Открыть библиотеку ассетов</a>
            </div>
          </div>
        )}
      </div>
      {generating && category && (
        <GenerateModal category={category} formatIds={formatIds} onClose={() => setGenerating(false)} onPick={(id) => { setGenerating(false); onPick(id); }} />
      )}
    </div>,
    document.body,
  );
}
