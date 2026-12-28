import { AssetImage } from "../components/AssetImage";
import { useState } from "react";
import { objectForFormat, changeObject, type DecorColor, type DecorSlot, type ExtraImage, type PostData, type Template } from "@gp/core";
import { assetUrl } from "../api";
import { useBrand } from "../context";
import { Section, Seg, Toggle } from "../components/ui";
import { ColorDots } from "../components/ColorDots";
import { SlotGrid } from "../components/SlotGrid";
import { AssetPicker } from "./AssetPicker";
import { useObjectFormats, LogRange, PlaceRows } from "./PlaceControls";

type Update = (fn: (d: PostData) => PostData, opts?: { separate?: boolean }) => void;

interface Props {
  template: Template;
  data: PostData;
  update: Update;
  formatIds: string[];
  assetNames: Record<string, string | undefined>;
  /** id ассета → категория (нужна для выбора цвета у abstract) */
  assetCats: Record<string, string | undefined>;
}

/** Абстракции общего набора: общий выключатель и правки места и размера в этом посте */
export function DecorPanel({ template, data, update, assetNames, assetCats }: Props) {
  const brand = useBrand();
  const items = (brand.decor?.items ?? []).filter((i) => i.enabled !== false);
  if (!template.solidBg || template.noDecor) return null;
  const on = data.decorOn !== false;
  const patch = (id: string, p: { on?: boolean; slot?: DecorSlot; size?: number; color?: DecorColor } | null) =>
    update(
      (d) => {
        const next = { ...(d.decor ?? {}) };
        if (p) next[id] = { ...next[id], ...p };
        else delete next[id];
        return { ...d, decor: next };
      },
      { separate: true },
    );
  return (
    <Section id="decor" title="Абстракции" meta={items.length ? (on ? undefined : "выкл.") : "нет набора"}>
      {items.length === 0 ? (
        <small className="ff-hint">Набор пуст. Элементы добавляются в «Бренд» → «Абстракции».</small>
      ) : (
        <>
          <Toggle label="Абстракции" hint="Общий набор бренда: стоят в одних и тех же местах во всех постах" checked={on} onChange={(v) => update((d) => ({ ...d, decorOn: v }), { separate: true })} />
          {on &&
            items.map((it) => {
              const ov = data.decor?.[it.id];
              const shown = ov?.on !== false;
              const size = ov?.size ?? it.size;
              return (
                <div key={it.id} className={`xrow ${shown ? "" : "off"}`}>
                  <div className="xrow-head">
                    <img src={assetUrl(it.assetId)} alt="" />
                    <strong>{it.title || assetNames[it.assetId] || "Абстракция"}</strong>
                    <input type="checkbox" className="sw" checked={shown} onChange={(e) => patch(it.id, { on: e.target.checked })} aria-label="Показывать" />
                  </div>
                  {shown && (
                    <div className="xrow-body">
                      <SlotGrid value={ov?.slot ?? it.slot} onChange={(slot) => patch(it.id, { slot })} />
                      <div className="xrow-side">
                        {assetCats[it.assetId] === "abstract" && <ColorDots value={ov?.color} onChange={(color) => patch(it.id, { color })} />}
                        <LogRange label="Размер" value={size} min={0.1} max={2} center={it.size} show={`${Math.round(size * 100)}%`} onChange={(v) => patch(it.id, { size: v })} />
                        {(ov?.slot || ov?.size || ov?.color) && (
                          <button className="btn ghost small" onClick={() => patch(it.id, null)}>
                            Как в наборе
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
        </>
      )}
    </Section>
  );
}

const ADD: { category: string; label: string; title: string }[] = [
  { category: "3d", label: "Модель", title: "Выберите модель или 3D-объект" },
  { category: "abstract", label: "Абстракция", title: "Выберите абстрактный элемент" },
  { category: "photos", label: "Фото", title: "Выберите фото" },
  { category: "ui-photos", label: "Фото интерфейса", title: "Выберите фото интерфейса" },
];

const newId = () => Math.random().toString(36).slice(2, 8);

/** Дополнительные картинки поста: модель, абстракция, фото. В слот или в любую точку. */
export function ExtrasPanel({ data, update, formatIds, assetNames, assetCats }: Props) {
  const [picker, setPicker] = useState<{ title: string; category: string } | null>(null);
  const extras = data.extras ?? [];
  const objectFormats = useObjectFormats(formatIds);
  const patch = (id: string, format: string, p: Partial<ExtraImage> | null) => update((d) => ({ ...d, extras: (d.extras ?? []).map((e) => (e.id === id ? changeObject(e, format, p) : e)) }));
  const remove = (id: string) => update((d) => ({ ...d, extras: (d.extras ?? []).filter((e) => e.id !== id) }), { separate: true });
  const add = (assetId: string, category: string) =>
    update(
      (d) => ({
        ...d,
        extras: [
          ...(d.extras ?? []),
          category === "abstract"
            ? { id: newId(), assetId, slot: "bl" as DecorSlot, x: 0.5, y: 0.5, size: 0.32 }
            : { id: newId(), assetId, x: 0.5, y: 0.7, size: 0.6, front: true },
        ],
      }),
      { separate: true },
    );
  return (
    <Section id="extras" title="Дополнительные картинки" meta={extras.length ? String(extras.length) : undefined}>
      {extras.map((base) => {
        const scope = objectFormats(base.id, base.byFormat, id => patch(base.id, id, null));
        const ex = objectForFormat(base, scope.id);
        return (
          <div key={ex.id} className="xrow">
            <div className="xrow-head">
              <AssetImage id={ex.assetId} category={assetCats[ex.assetId]} />
              <strong>{assetNames[ex.assetId] ?? "Картинка"}</strong>
              <button className="btn ghost small" onClick={() => remove(ex.id)}>
                Убрать
              </button>
            </div>
            {scope.controls}
            {scope.resetButton}
            <Seg
              value={ex.slot ? "slot" : "free"}
              options={[["slot", "В слот"], ["free", "Свободно"]]}
              onChange={(v) => patch(ex.id, scope.id, v === "slot" ? { slot: ex.slot ?? "br" } : { slot: undefined })}
            />
            <PlaceRows v={ex} patch={(p) => patch(ex.id, scope.id, p)} showColor={assetCats[ex.assetId] === "abstract"} showFront />
          </div>
        );
      })}
      <div className="xrow-add">
        {ADD.map((a) => (
          <button key={a.category} className="btn small" onClick={() => setPicker({ title: a.title, category: a.category })}>
            + {a.label}
          </button>
        ))}
      </div>
      {picker && (
        <AssetPicker
          title={picker.title}
          category={picker.category}
          formatIds={formatIds}
          value={null}
          onPick={(id) => {
            if (id) add(id, picker.category);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </Section>
  );
}
