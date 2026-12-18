import { useAssets } from "../context";
import { AssetImage, assetSize } from "../components/AssetImage";
import { UploadCategory } from "../components/UploadCategory";
import { Like } from "../components/Likes";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ASSET_CATEGORIES, type AssetCategory, type AssetMeta } from "@gp/core";
import { CLOUD, rememberAsset } from "../api";
import { useToast } from "../toast";
import { useBrand } from "../context";
import { processAssetUpload } from "../cloud/imageProcess";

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
  const { data: assets, error, reload, setData } = useAssets();
  const { formats } = useBrand();
  const [onlyFit, setOnlyFit] = useState(category !== "ui-photos");
  const [choosing, setChoosing] = useState(false);
  const target = useRef<AssetCategory>("photos");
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
    const fits = (a: AssetMeta) => a.category === "3d" || !formatIds.length || !a.formats.length || a.formats.some((f) => formatIds.includes(f));
    const byText = active.filter(matchText);
    return {
      list: onlyFit ? byText.filter(fits) : byText,
      hiddenByFormat: byText.length - byText.filter(fits).length,
    };
  }, [assets, category, formatIds, onlyFit, q]);

  const catLabel = category ? ASSET_CATEGORIES.find((c) => c.id === category)?.label ?? category : "все категории";
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  /** Свой файл: кладём в библиотеку в категорию этого поля и сразу выбираем */
  async function uploadOwn(file: File, category: AssetCategory) {
    setUploading(true);
    try {
      const fd = CLOUD
        ? (await processAssetUpload(file, category, formats.items)).fd
        : (() => {
            const d = new FormData();
            d.append("files", file);
            d.append("category", category);
            return d;
          })();
      const res = await fetch("/api/assets", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      const made = body.created?.[0];
      if (made?.id) {
        rememberAsset(made);
        setData(list => [made, ...(list ?? []).filter(a => a.id !== made.id)]);
        reload();
        toast(`«${made.name}» добавлен в библиотеку, категория «${ASSET_CATEGORIES.find(c => c.id === category)?.label}»`);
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
              <button className="btn" disabled={uploading} onClick={() => setChoosing(true)}>{uploading ? "Загружаю…" : "Загрузить свой файл"}</button>
              <input ref={fileRef} type="file" hidden accept="image/*,.svg" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadOwn(f, target.current); e.target.value = ""; }} />
            </>
          )}
        </div>
        {choosing && <UploadCategory onClose={() => setChoosing(false)} onPick={(id) => {
          target.current = id;
          setChoosing(false);
          fileRef.current?.click();
        }} />}
        {error && <p className="form-error">{error}</p>}
        <div className="picker-grid">
          {list.map((a) => (
            <div className="like-wrap" key={a.id}>
              <button className={`asset-card ${a.id === value ? "picked" : ""}`} onClick={() => onPick(a.id)} title={a.name}>
                <div className={`thumb ${a.hasAlpha ? "alpha" : ""}`}>
                  <AssetImage id={a.id} category={a.category} alt={a.name} />
                </div>
                <div className="asset-info">
                  <strong>{a.name}</strong>
                  <span className="muted">{assetSize(a)}</span>
                </div>
              </button>
              <Like kind="asset" id={a.id} />
            </div>
          ))}
        </div>
        {assets && list.length === 0 && (
          <div className="placeholder">
            В категории «{catLabel}» нет ассетов{onlyFit && hiddenByFormat > 0 ? `, подходящих по формату (скрыто: ${hiddenByFormat})` : ""}.
            <div className="row" style={{ marginTop: 12, justifyContent: "center" }}>
              {category && <button className="btn primary" onClick={() => setChoosing(true)}>Загрузить свой файл</button>}
              <a className="btn" href="#/assets" target="_blank" rel="noreferrer">Открыть библиотеку ассетов</a>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
