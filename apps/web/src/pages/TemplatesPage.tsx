import { useMemo, useState } from "react";
import { moveInList, useDragReorder } from "../dnd";
import { defaultPostData, type Template } from "@gp/core";
import { duplicateTemplate, fetchAllTemplates, reorderTemplates, saveTemplate } from "../api";
import { useBrand, useDesigner } from "../context";
import { useLive } from "../live";
import { useToast } from "../toast";
import { logoUrls, useFontsReady, useImageMap } from "../studio/browser";
import { PostCanvas } from "../studio/PostCanvas";
import { TemplateEditor } from "./TemplateEditor";
import { FormatsEditor } from "./FormatsEditor";

/** Раздел «Шаблоны»: список, редактор шаблона (#/templates/<id>) и справочник форматов (#/templates/formats). */
export function TemplatesPage({ sub }: { sub: string }) {
  if (sub === "formats") return <FormatsEditor />;
  if (sub) return <TemplateEditor key={sub} id={sub} />;
  return <TemplatesHome />;
}

export function TemplatesTabs({ active }: { active: "templates" | "formats" }) {
  return (
    <nav className="tabs">
      <a href="#/templates" className={active === "templates" ? "on" : ""}>Шаблоны</a>
      <a href="#/templates/formats" className={active === "formats" ? "on" : ""}>Форматы</a>
    </nav>
  );
}

type BrandFilter = "all" | "gp" | "conf";

function TemplatesHome() {
  const brand = useBrand();
  const designer = useDesigner();
  const toast = useToast();
  const ready = useFontsReady(brand.tokens);
  const logos = useImageMap(useMemo(() => logoUrls(brand), [brand]));
  const { data: templates, error, reload } = useLive("templates", fetchAllTemplates);
  const [filter, setFilter] = useState<BrandFilter>("all");
  const [showArchive, setShowArchive] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const all = useMemo(() => {
    const list = templates ?? [];
    if (!localOrder) return list;
    const rank = new Map(localOrder.map((id, i) => [id, i]));
    return [...list].sort((a, b) => (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6));
  }, [templates, localOrder]);
  const archived = all.filter((t) => t.archived).length;
  const shown = all.filter((t) => (showArchive ? t.archived : !t.archived) && (filter === "all" || t.brand === filter));

  async function run(id: string, job: () => Promise<unknown>, done?: string) {
    setBusy(id);
    try {
      await job();
      if (done) toast(done, "ok");
      reload();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const patch = (t: Template, p: Partial<Template>, done?: string) => run(t.id, () => saveTemplate({ ...t, ...p }), done);

  /** Перетаскивание карточки: шаблон встаёт на место того, на который его бросили (среди не архивных) */
  async function dropOn(from: number, to: number) {
    const ids = all.filter((x) => !x.archived).map((x) => x.id);
    const next = moveInList(ids, ids.indexOf(shown[from].id), ids.indexOf(shown[to].id));
    if (next === ids) return;
    setLocalOrder(next);
    try {
      await reorderTemplates(next);
      reload();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setLocalOrder(null);
    }
  }
  const dnd = useDragReorder(dropOn, designer && !showArchive && !busy);

  async function duplicate(t: Template) {
    setBusy(t.id);
    try {
      const copy = await duplicateTemplate(t.id);
      toast(`Создана копия «${copy.title}». Она скрыта из студии, пока вы её не включите.`, "ok");
      location.hash = `#/templates/${copy.id}`;
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(null);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Шаблоны</h1>
          <p className="muted">
            Типы постов для студии: поля, лимиты, форматы и раскладка слоёв. Всё лежит в папке <code>templates/</code>, правки сразу видны в студии.
            {!designer && " Смотреть могут все, менять можно в режиме дизайнера."}
          </p>
        </div>
      </div>
      <TemplatesTabs active="templates" />

      <div className="toolbar">
        <div className="chips">
          {([["all", "Все"], ["gp", "GamePush"], ["conf", "GP CONF"]] as [BrandFilter, string][]).map(([id, label]) => (
            <button key={id} className={`chip ${filter === id ? "on" : ""}`} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>
        <label className="switch">
          <input type="checkbox" checked={showArchive} onChange={(e) => setShowArchive(e.target.checked)} />
          <span>Архив{archived ? ` (${archived})` : ""}</span>
        </label>
      </div>

      {error && <p className="form-error">{error}</p>}
      {templates && shown.length === 0 && <div className="placeholder">{showArchive ? "В архиве пусто." : "Шаблонов нет."}</div>}

      <div className="tpl-grid">
        {shown.map((t, idx) => {
          const format = brand.formats.items.find((f) => t.formats.includes(f.id) && f.width && f.height);
          const hidden = t.enabled === false;
          const { className: dndClass, ...dragProps } = dnd.item(idx);
          return (
            <div key={t.id} {...dragProps} className={`tpl-card admin ${hidden || t.archived ? "dim" : ""} ${dndClass}${designer && !showArchive ? " draggable" : ""}`}>
              <a className="tpl-preview" draggable={false} href={`#/templates/${t.id}`} aria-label={`Открыть шаблон ${t.title}`}>
                {format && (
                  <PostCanvas
                    ready={ready}
                    label={`Предпросмотр шаблона ${t.title}`}
                    args={{ brand: brand.tokens, template: t, format, lang: "ru", data: defaultPostData(t), images: {}, logos, assets: {}, scale: Math.min(0.4, 420 / format.width!), placeholders: true }}
                  />
                )}
              </a>
              <div className="tpl-info">
                <a href={`#/templates/${t.id}`} draggable={false} className="tpl-title"><strong>{t.title}</strong></a>
                <span className="muted">{t.description}</span>
                <span className="row wrap">
                  <code className="badge">{t.id}</code>
                  <span className="badge">{t.formats.length} {t.formats.length === 1 ? "формат" : t.formats.length < 5 ? "формата" : "форматов"}</span>
                  {t.brand === "conf" && <span className="badge ok">GP CONF</span>}
                  {t.archived ? <span className="badge">в архиве</span> : hidden && <span className="badge warn">скрыт из студии</span>}
                </span>
                {designer && (
                  <div className="tpl-actions">
                    {!t.archived && (
                      <label className="switch" title="Видит ли шаблон маркетолог в студии">
                        <input type="checkbox" checked={!hidden} disabled={busy === t.id} onChange={(e) => patch(t, { enabled: e.target.checked })} />
                        <span>В студии</span>
                      </label>
                    )}
                    <span className="spacer" />
                    <button className="btn ghost" disabled={busy === t.id} onClick={() => duplicate(t)}>Копия</button>
                    {t.archived ? (
                      <button className="btn ghost" disabled={busy === t.id} onClick={() => patch(t, { archived: false }, `«${t.title}» возвращён из архива`)}>Вернуть</button>
                    ) : (
                      <button className="btn ghost" disabled={busy === t.id} onClick={() => patch(t, { archived: true }, `«${t.title}» в архиве. Черновики с ним продолжат открываться.`)}>В архив</button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
