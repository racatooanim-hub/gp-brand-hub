import { useMemo, useState } from "react";
import { defaultPostData, postTitle, type Template } from "@gp/core";
import { STATIC, createDraft, deleteDraft, deleteExport, fetchDrafts, fetchExports, fetchTemplates, saveDraft, type DraftDto, type ExportDto } from "../api";
import { useBrand } from "../context";
import { useLive } from "../live";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { logoUrls, useFontsReady, useImageMap } from "../studio/browser";
import { PostCanvas } from "../studio/PostCanvas";
import { PostThumb } from "../studio/PostThumb";
import { StudioEditor } from "./StudioEditor";

const fmtDate = (iso: string) => new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function StudioPage({ draftId }: { draftId?: string }) {
  return draftId ? <StudioEditor key={draftId} draftId={draftId} /> : <StudioHome />;
}

function TemplateCard({ t, ready, onCreate, busy }: { t: Template; ready: boolean; onCreate: () => void; busy: boolean }) {
  const brand = useBrand();
  const logos = useImageMap(useMemo(() => logoUrls(brand), [brand]));
  const format = brand.formats.items.find((f) => t.formats.includes(f.id) && f.width && f.height);
  const data = useMemo(() => defaultPostData(t), [t]);
  return (
    <button className="tpl-card" onClick={onCreate} disabled={busy}>
      <div className="tpl-preview">
        {format && (
          <PostCanvas
            ready={ready}
            label={`Предпросмотр шаблона ${t.title}`}
            args={{ brand: brand.tokens, template: t, format, lang: "ru", data, images: {}, logos, assets: {}, scale: Math.min(0.4, 420 / format.width!), placeholders: true }}
          />
        )}
      </div>
      <div className="tpl-info">
        <strong>{t.title}</strong>
        <span className="muted">{t.description}</span>
        <span className="row wrap">
          <span className="badge">{t.formats.length} {t.formats.length === 1 ? "формат" : t.formats.length < 5 ? "формата" : "форматов"}</span>
          {t.brand === "conf" && <span className="badge ok">GP CONF</span>}
        </span>
      </div>
    </button>
  );
}

function StudioHome() {
  const brand = useBrand();
  const toast = useToast();
  const ask = useConfirm();
  const ready = useFontsReady(brand.tokens);
  const { data: templates, error } = useLive("templates", fetchTemplates);
  const { data: drafts, reload: reloadDrafts } = useLive([], fetchDrafts);
  const { data: exports, reload: reloadExports } = useLive([], fetchExports);
  const [busy, setBusy] = useState(false);
  const [draftsBoxH, setDraftsBoxH] = useState(() => Number(localStorage.getItem("gp.draftsH")) || 0);

  const tplById = useMemo(() => Object.fromEntries((templates ?? []).map((t) => [t.id, t])), [templates]);
  const logos = useImageMap(useMemo(() => logoUrls(brand), [brand]));

  async function create(t: Template) {
    setBusy(true);
    try {
      const d = await createDraft(t.id, defaultPostData(t));
      location.hash = `#/studio/${d.id}`;
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  }

  const examples = useMemo(() => (drafts ?? []).filter((d) => d.data?.example), [drafts]);
  const plain = useMemo(() => (drafts ?? []).filter((d) => !d.data?.example), [drafts]);

  async function useAsBase(d: DraftDto) {
    try {
      const copy = await createDraft(d.templateId, { ...d.data, example: false }, d.name ? `${d.name} (по образцу)` : "");
      location.hash = `#/studio/${copy.id}`;
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function unmark(d: DraftDto) {
    try {
      await saveDraft(d.id, { data: { ...d.data, example: false } });
      reloadDrafts();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function reopen(x: ExportDto) {
    try {
      const d = await createDraft(x.templateId, x.data, x.name);
      location.hash = `#/studio/${d.id}`;
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function remove(id: string) {
    if (!(await ask("Удалить черновик?"))) return;
    try {
      await deleteDraft(id);
      reloadDrafts();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeExport(id: string) {
    if (!(await ask("Удалить экспорт из истории вместе с файлами? Это нельзя отменить."))) return;
    try {
      await deleteExport(id);
      reloadExports();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Студия постов</h1>
          <p className="muted">Выберите шаблон, заполните текст на русском и английском, проверьте превью во всех форматах и скачайте ZIP. Всё сохраняется автоматически.</p>
        </div>
      </div>

      {error && <p className="form-error">{error}</p>}
      {examples.length > 0 && (
        <>
          <h3>Удачные посты<span className="muted"> · {examples.length}</span></h3>
          <div className="example-strip">
            {examples.map((d) => (
              <div key={d.id} className="example-card">
                <a href={`#/studio/${d.id}`} className="thumb-link" title="Открыть пост">
                  {tplById[d.templateId] ? <PostThumb template={tplById[d.templateId]} data={d.data} logos={logos} ready={ready} size={168} /> : <span className="post-thumb" />}
                </a>
                <strong>{d.name || (tplById[d.templateId] ? postTitle(tplById[d.templateId], d.data) : "Без названия")}</strong>
                <button className="btn ghost" onClick={() => useAsBase(d)}>Сделать по образцу</button>
                <button className="btn ghost" onClick={() => unmark(d)}>Убрать из удачных</button>
              </div>
            ))}
          </div>
        </>
      )}
      <h3>Черновики{plain.length > 0 && <span className="muted"> · {plain.length}</span>}</h3>
      {drafts && plain.length === 0 && <div className="placeholder">Черновиков пока нет. Они появятся, как только вы начнёте новый пост.</div>}
      {plain.length > 0 && (
        <ul
          className="rows drafts-box"
          style={draftsBoxH ? { height: draftsBoxH } : undefined}
          onPointerUp={(e) => {
            const h = e.currentTarget.offsetHeight;
            if (h !== draftsBoxH) {
              setDraftsBoxH(h);
              try { localStorage.setItem("gp.draftsH", String(h)); } catch { /* без сохранения */ }
            }
          }}
        >
          {plain.map((d) => (
            <li key={d.id}>
              <a href={`#/studio/${d.id}`} className="thumb-link" tabIndex={-1} aria-hidden>
                {tplById[d.templateId] ? <PostThumb template={tplById[d.templateId]} data={d.data} logos={logos} ready={ready} /> : <span className="post-thumb" />}
              </a>
              <a href={`#/studio/${d.id}`} className="row-main">
                <strong>{d.name || (tplById[d.templateId] ? postTitle(tplById[d.templateId], d.data) : "Без названия")}</strong>
                <span className="muted">{tplById[d.templateId]?.title ?? d.templateId} · изменён {fmtDate(d.updatedAt)}</span>
              </a>
              <button className="btn ghost danger" onClick={() => remove(d.id)}>Удалить</button>
            </li>
          ))}
        </ul>
      )}

      <h3>Создать пост</h3>
      <div className="tpl-grid">
        {templates?.map((t) => <TemplateCard key={t.id} t={t} ready={ready} busy={busy} onCreate={() => create(t)} />)}
      </div>
      {templates && templates.length === 0 && <div className="placeholder">В папке templates нет включённых шаблонов.</div>}

      <h3>История экспортов</h3>
      {exports && exports.length === 0 && <div className="placeholder">Экспортов пока нет.</div>}
      <ul className="rows">
        {exports?.map((x) => {
          const thumbs = x.files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name)).slice(0, 4);
          return (
            <li key={x.id}>
              {tplById[x.templateId] ? (
                <PostThumb template={tplById[x.templateId]} data={x.data} logos={logos} ready={ready} />
              ) : (
                <div className="thumbs">
                  {thumbs.map((f) => <img key={f.name} src={`/files/exports/${x.id}/${encodeURIComponent(f.name)}`} alt="" loading="lazy" />)}
                </div>
              )}
              <div className="row-main">
                <strong>{x.name || tplById[x.templateId]?.title || x.templateId}</strong>
                <span className="muted">{fmtDate(x.createdAt)} · файлов: {STATIC ? (x as ExportDto & { count?: number }).count ?? 0 : x.files.length}</span>
              </div>
              {!STATIC && <a className="btn ghost" href={`/api/exports/${x.id}/zip`}>ZIP</a>}
              <button className="btn ghost" onClick={() => reopen(x)}>Открыть как новый черновик</button>
              <button className="btn ghost danger" onClick={() => removeExport(x.id)}>Удалить</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
