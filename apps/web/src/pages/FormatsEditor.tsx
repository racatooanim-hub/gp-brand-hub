import { useEffect, useMemo, useState } from "react";
import { FORMAT_ID_RE, LAYOUT_CLASSES, layoutClassOf, validateFormats, type FormatItem } from "@gp/core";
import { fetchAllTemplates, putFile } from "../api";
import { useBrand, useDesigner } from "../context";
import { useLive } from "../live";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { Seg, Toggle } from "../components/ui";
import { TemplatesTabs } from "./TemplatesPage";

type Bundle = { draft?: boolean; note?: string; items: FormatItem[] };

function NumIn({ value, onChange, min = 0, step = 1, placeholder }: { value: number | null | undefined; onChange: (v: number | null) => void; min?: number; step?: number; placeholder?: string }) {
  return <input type="number" min={min} step={step} value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />;
}

/** Схема формата в масштабе: безопасная зона и подпись про интерфейс площадки */
function FormatSketch({ f }: { f: FormatItem }) {
  if (!f.width || !f.height) return <div className="fsketch empty">Размер уточнить</div>;
  const k = Math.min(150 / f.width, 150 / f.height);
  const s = f.safe;
  return (
    <div className="fsketch" style={{ width: f.width * k, height: f.height * k }}>
      {s && <div className="fsketch-safe" style={{ left: s.left * k, top: s.top * k, right: s.right * k, bottom: s.bottom * k }} />}
      <small>{f.width}×{f.height}</small>
    </div>
  );
}

/** Справочник форматов: размеры, безопасные зоны, минимальный кегль, видео. Пишется в formats/formats.json. */
export function FormatsEditor() {
  const brand = useBrand();
  const designer = useDesigner();
  const toast = useToast();
  const ask = useConfirm();
  const { data: templates } = useLive("templates", fetchAllTemplates);
  // base: версия файла, с которой начали править. Правки считаем от неё, а не от того, что лежит на диске сейчас
  const [base, setBase] = useState<Bundle>(() => structuredClone(brand.formats));
  const [draft, setDraft] = useState<Bundle>(() => structuredClone(brand.formats));
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const outdated = dirty && JSON.stringify(brand.formats) !== JSON.stringify(base);

  // Файл поменялся снаружи, а своих правок нет: подтягиваем
  useEffect(() => {
    if (!dirty) {
      setBase(structuredClone(brand.formats));
      setDraft(structuredClone(brand.formats));
      setFresh(new Set());
    }
  }, [brand.formats]);

  const problems = useMemo(() => validateFormats(draft, templates ?? []), [draft, templates]);
  const usedBy = (id: string) => (templates ?? []).filter((t) => t.formats.includes(id));

  const upd = (i: number, fn: (f: FormatItem) => void) =>
    setDraft((d) => {
      const n = structuredClone(d);
      fn(n.items[i]);
      return n;
    });

  function add() {
    setDraft((d) => {
      let k = 1;
      while (d.items.some((f) => f.id === `format-${k}`)) k++;
      const item: FormatItem = { id: `format-${k}`, title: "Новый формат", use: "", width: 1080, height: 1080, safe: { top: 80, right: 80, bottom: 80, left: 80 }, minFont: 36, video: null, platformUi: "Нет" };
      setFresh((s) => new Set(s).add(d.items.length));
      return { ...d, items: [...d.items, item] };
    });
  }

  async function remove(i: number) {
    const f = draft.items[i];
    if (!(await ask(`Убрать формат «${f.title}» из справочника?`))) return;
    setDraft((d) => ({ ...d, items: d.items.filter((_, j) => j !== i) }));
    setFresh(new Set());
  }

  async function save() {
    if (problems.length) return toast(problems[0], "error");
    setSaving(true);
    try {
      await putFile("formats", draft);
      setBase(structuredClone(draft));
      setFresh(new Set());
      toast("Форматы сохранены. Студия и шаблоны уже их видят.", "ok");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Форматы</h1>
          <p className="muted">
            Справочник размеров: ширина, высота, безопасные зоны, где проходит интерфейс площадки, минимальный кегль и длительность видео. Файл <code>formats/formats.json</code>.
            {draft.note && ` ${draft.note}`}
          </p>
        </div>
        {designer && (
          <div className="row">
            <button className="btn ghost" disabled={!dirty} onClick={() => { setBase(structuredClone(brand.formats)); setDraft(structuredClone(brand.formats)); setFresh(new Set()); }}>Сбросить</button>
            <button className="btn primary" disabled={!dirty || saving || problems.length > 0} onClick={save}>{saving ? "Сохраняю…" : "Сохранить форматы"}</button>
          </div>
        )}
      </div>
      <TemplatesTabs active="formats" />
      {!designer && <p className="notice">Только просмотр. Чтобы менять форматы, включите «Режим дизайнера» внизу меню.</p>}
      {outdated && <p className="notice">Файл форматов изменился, пока вы правили. «Сохранить» запишет вашу версию поверх, «Сбросить» покажет новую.</p>}
      {problems.length > 0 && (
        <div className="summary bad">
          <details open>
            <summary>Нельзя сохранить: {problems.length}</summary>
            <ul className="issues">{problems.map((p, i) => <li key={i} className="error"><span className="badge bad">Ошибка</span><div>{p}</div></li>)}</ul>
          </details>
        </div>
      )}

      <fieldset className="tpl-fs" disabled={!designer}>
        <div className="fmt-list">
          {draft.items.map((f, i) => {
            const users = usedBy(f.id);
            const cls = layoutClassOf(f);
            return (
              <div key={i} className="fmt-card">
                <FormatSketch f={f} />
                <div className="fmt-fields">
                  <div className="fmt-row">
                    <label className="ff"><span className="ff-label">Название</span><input value={f.title} onChange={(e) => upd(i, (x) => void (x.title = e.target.value))} /></label>
                    <label className="ff">
                      <span className="ff-label">id</span>
                      <input value={f.id} disabled={!fresh.has(i)} title={fresh.has(i) ? "Латиницей, без пробелов" : "id существующего формата не меняется: на него ссылаются шаблоны и ассеты"} onChange={(e) => upd(i, (x) => void (x.id = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")))} />
                      {fresh.has(i) && !FORMAT_ID_RE.test(f.id) && <small className="ff-hint">Латиница, цифры и дефис, от 2 символов</small>}
                    </label>
                    <label className="ff wide"><span className="ff-label">Где используется</span><input value={f.use} onChange={(e) => upd(i, (x) => void (x.use = e.target.value))} /></label>
                  </div>
                  <div className="fmt-row">
                    <label className="ff"><span className="ff-label">Ширина, px</span><NumIn value={f.width} min={16} onChange={(v) => upd(i, (x) => void (x.width = v))} /></label>
                    <label className="ff"><span className="ff-label">Высота, px</span><NumIn value={f.height} min={16} onChange={(v) => upd(i, (x) => void (x.height = v))} /></label>
                    <label className="ff"><span className="ff-label">Экспорт ×</span><NumIn value={f.exportScale ?? 1} min={1} step={1} onChange={(v) => upd(i, (x) => void (v && v > 1 ? (x.exportScale = v) : delete x.exportScale))} /></label>
                    <label className="ff"><span className="ff-label">Мин. кегль, px</span><NumIn value={f.minFont} min={1} onChange={(v) => upd(i, (x) => void (x.minFont = v))} /></label>
                  </div>
                  <div className="fmt-row">
                    <div className="ff">
                      <span className="ff-label">Безопасная зона: сверху, справа, снизу, слева</span>
                      <div className="safe-inputs">
                        {(["top", "right", "bottom", "left"] as const).map((side) => (
                          <NumIn key={side} value={f.safe?.[side] ?? null} placeholder="—" onChange={(v) => upd(i, (x) => void (x.safe = { ...(x.safe ?? { top: 0, right: 0, bottom: 0, left: 0 }), [side]: v ?? 0 }))} />
                        ))}
                      </div>
                    </div>
                    <div className="ff">
                      <span className="ff-label">Видео, секунд</span>
                      <div className="safe-inputs">
                        <input type="checkbox" checked={!!f.video} onChange={(e) => upd(i, (x) => void (x.video = e.target.checked ? { minSec: 3, maxSec: 8 } : null))} title="Формат подходит для видео" />
                        {f.video && (
                          <>
                            <NumIn value={f.video.minSec} min={1} onChange={(v) => upd(i, (x) => void (x.video = { ...x.video!, minSec: v ?? 1 }))} />
                            <NumIn value={f.video.maxSec} min={1} onChange={(v) => upd(i, (x) => void (x.video = { ...x.video!, maxSec: v ?? 1 }))} />
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <label className="ff"><span className="ff-label">Интерфейс площадки</span><input value={f.platformUi} placeholder="Например: сверху аватар и название, снизу поле ответа" onChange={(e) => upd(i, (x) => void (x.platformUi = e.target.value))} /></label>
                  <div className="fmt-row">
                    <div className="ff">
                      <span className="ff-label">Класс раскладки</span>
                      <Seg
                        value={(f.layoutClass as string | undefined) ?? "auto"}
                        options={[["auto", `Сам (${LAYOUT_CLASSES.find((c) => c.id === layoutClassOf({ ...f, layoutClass: undefined }))?.title ?? ""})`], ...LAYOUT_CLASSES.map((c) => [c.id, c.title] as [string, string])]}
                        onChange={(v) => upd(i, (x) => void (v === "auto" ? delete x.layoutClass : (x.layoutClass = v)))}
                      />
                      <small className="ff-hint">Какую общую раскладку шаблона берёт формат. Сейчас: {LAYOUT_CLASSES.find((c) => c.id === cls)?.title}.</small>
                    </div>
                  </div>
                  <Toggle label="Размер уточнить" hint="Формат без точного размера: в студии не показывается." checked={!!f.verify} onChange={(v) => upd(i, (x) => void (v ? (x.verify = true) : delete x.verify))} />
                  <div className="row wrap fmt-foot">
                    <span className="muted small">{users.length ? `Шаблоны: ${users.map((t) => t.title).join(", ")}` : "Ни один шаблон не использует"}</span>
                    <span className="spacer" />
                    <button className="btn ghost danger" disabled={users.length > 0} title={users.length ? "Сначала уберите формат из шаблонов" : ""} onClick={() => remove(i)}>Убрать формат</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <button className="btn" onClick={add}>+ Формат</button>
      </fieldset>
    </div>
  );
}
