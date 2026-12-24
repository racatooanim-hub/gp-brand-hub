import { Like } from "../components/Likes";
import { MarkerText } from "../components/MarkerText";
import { useMemo, useState } from "react";
import { postTitle, type FormatItem, type Template } from "@gp/core";
import { fetchDrafts } from "../api";
import { useBrand } from "../context";
import { useLive } from "../live";
import { AuthorChip } from "../components/Avatar";
import { logoUrls, useFontsReady, useImageMap } from "./browser";
import { PostThumb, useThumbAssets } from "./PostThumb";

interface Props {
  /** Шаблон, чьи удачные посты показываем; для превью берётся именно он (в редакторе шаблона это несохранённая версия) */
  template: Template;
  /** Черновик, который не нужно показывать (тот, что сейчас открыт) */
  excludeId?: string;
  /** Формат превью: по умолчанию квадратный (или ближайший к квадрату) формат шаблона */
  format?: FormatItem | null;
  /** Максимум постов в ряду */
  limit?: number;
  /** Ключ для запоминания свёрнутого состояния */
  storageKey: string;
  title?: string;
}

const WIDTH = 320;

/** Правая колонка с удачными постами шаблона: один вертикальный ряд крупных превью, сворачивается. */
export function ExamplesRail({ template, excludeId, format, limit, storageKey, title = "Образцы" }: Props) {
  const brand = useBrand();
  const ready = useFontsReady(brand.tokens);
  const logos = useImageMap(useMemo(() => logoUrls(brand), [brand]));
  const assets = useThumbAssets();
  const { data: drafts } = useLive("drafts", fetchDrafts);
  const key = `gp.rail.${storageKey}`;
  const [closed, setClosed] = useState(() => localStorage.getItem(key) === "1");
  const toggle = () =>
    setClosed((c) => {
      try { localStorage.setItem(key, c ? "0" : "1"); } catch { /* без сохранения */ }
      return !c;
    });

  const items = useMemo(() => {
    const list = (drafts ?? [])
      .filter((d) => d.templateId === template.id && d.data?.example && d.id !== excludeId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return limit ? list.slice(0, limit) : list;
  }, [drafts, template.id, excludeId, limit]);

  return (
    <aside className={`examples-rail ${closed ? "closed" : ""}`} aria-label={title}>
      <button className="rail-head" onClick={toggle} aria-expanded={!closed} title={closed ? "Показать образцы" : "Свернуть"}>
        <b className="rail-chev" aria-hidden />
        <MarkerText>{title}</MarkerText>
        {!closed && drafts && <small className="muted"> · {items.length}</small>}
      </button>
      {!closed && (
        <div className="rail-list">
          {drafts && items.length === 0 && <p className="muted small rail-empty">Образцов этого шаблона пока нет.</p>}
          {items.map((d) => (
            <div key={d.id} className="like-wrap">
              <a href={`#/studio/${d.id}`} className="rail-card" title="Открыть пример">
                <PostThumb assets={assets} template={template} data={d.data} logos={logos} ready={ready} format={format} width={WIDTH} label={template.title} />
                <strong title={template.title}>{d.name || postTitle(template, d.data)}</strong>
                <AuthorChip login={d.author} />
              </a>
              <Like kind="draft" id={d.id} />
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
