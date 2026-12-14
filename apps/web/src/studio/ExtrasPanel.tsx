import { useState } from "react";
import { DECOR_SLOT_TITLES, type DecorColor, type DecorSlot, type ExtraImage, type PostData, type Template } from "@gp/core";
import { assetUrl } from "../api";
import { useBrand } from "../context";
import { Section, Seg, Toggle } from "../components/ui";
import { ColorDots } from "../components/ColorDots";
import { SlotGrid } from "../components/SlotGrid";
import { AssetPicker } from "./AssetPicker";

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

function Range({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return (
    <div className="ff">
      <div className="ff-head">
        <span className="ff-label">{label}</span>
        <span className="ff-value">{show}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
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
        <small className="ff-hint">Набор пуст. Загрузите абстрактные элементы в «Ассеты» (категория «Абстрактные элементы») и добавьте их в «Бренд» → «Абстракции»: они сами встанут одинаково во всех постах.</small>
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
                        <Range label="Размер" value={size} min={0.1} max={2} step={0.01} show={`${Math.round(size * 100)}%`} onChange={(v) => patch(it.id, { size: v })} />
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
];

const newId = () => Math.random().toString(36).slice(2, 8);

/** Дополнительные картинки поста: модель, абстракция, фото. В слот или в любую точку. */
export function ExtrasPanel({ data, update, formatIds, assetNames, assetCats }: Props) {
  const [picker, setPicker] = useState<{ title: string; category: string } | null>(null);
  const extras = data.extras ?? [];
  const patch = (id: string, p: Partial<ExtraImage>) => update((d) => ({ ...d, extras: (d.extras ?? []).map((e) => (e.id === id ? { ...e, ...p } : e)) }));
  const remove = (id: string) => update((d) => ({ ...d, extras: (d.extras ?? []).filter((e) => e.id !== id) }), { separate: true });
  const add = (assetId: string, category: string) =>
    update(
      (d) => ({
        ...d,
        extras: [
          ...(d.extras ?? []),
          category === "abstract"
            ? { id: newId(), assetId, slot: "tr" as DecorSlot, x: 0.5, y: 0.5, size: 0.5 }
            : { id: newId(), assetId, x: 0.5, y: 0.7, size: 0.6, front: true },
        ],
      }),
      { separate: true },
    );
  return (
    <Section id="extras" title="Дополнительные картинки" meta={extras.length ? String(extras.length) : undefined}>
      {extras.map((ex) => (
        <div key={ex.id} className="xrow">
          <div className="xrow-head">
            <img src={assetUrl(ex.assetId)} alt="" />
            <strong>{assetNames[ex.assetId] ?? "Картинка"}</strong>
            <button className="btn ghost small" onClick={() => remove(ex.id)}>
              Убрать
            </button>
          </div>
          <Seg
            value={ex.slot ? "slot" : "free"}
            options={[["slot", "В слот"], ["free", "Свободно"]]}
            onChange={(v) => patch(ex.id, v === "slot" ? { slot: ex.slot ?? "br" } : { slot: undefined })}
          />
          {ex.slot ? (
            <div className="xrow-body">
              <SlotGrid value={ex.slot} onChange={(slot) => patch(ex.id, { slot })} />
              <small className="ff-hint">{DECOR_SLOT_TITLES[ex.slot]}. Крайние места чуть уходят за край холста.</small>
            </div>
          ) : (
            <>
              <Range label="По горизонтали" value={ex.x} min={-0.2} max={1.2} step={0.005} show={`${Math.round(ex.x * 100)}%`} onChange={(x) => patch(ex.id, { x })} />
              <Range label="По вертикали" value={ex.y} min={-0.2} max={1.2} step={0.005} show={`${Math.round(ex.y * 100)}%`} onChange={(y) => patch(ex.id, { y })} />
            </>
          )}
          <Range label="Размер" value={ex.size} min={0.05} max={2.5} step={0.01} show={`${Math.round(ex.size * 100)}%`} onChange={(size) => patch(ex.id, { size })} />
          {assetCats[ex.assetId] === "abstract" && <ColorDots value={ex.color} onChange={(color) => patch(ex.id, { color })} />}
          <Seg value={ex.front ? "front" : "back"} options={[["back", "Под текстом"], ["front", "Поверх всего"]]} onChange={(v) => patch(ex.id, { front: v === "front" })} />
          <Range label="Поворот" value={ex.rotate ?? 0} min={-180} max={180} step={1} show={`${ex.rotate ?? 0}°`} onChange={(rotate) => patch(ex.id, { rotate })} />
          <Range label="Прозрачность" value={ex.opacity ?? 1} min={0.1} max={1} step={0.05} show={`${Math.round((ex.opacity ?? 1) * 100)}%`} onChange={(opacity) => patch(ex.id, { opacity })} />
          <Toggle label="Отразить" checked={!!ex.flip} onChange={(flip) => patch(ex.id, { flip })} />
        </div>
      ))}
      <div className="xrow-add">
        {ADD.map((a) => (
          <button key={a.category} className="btn small" onClick={() => setPicker({ title: a.title, category: a.category })}>
            + {a.label}
          </button>
        ))}
      </div>
      <small className="ff-hint">Картинка ложится на пост: модель, абстракция или фото. Её можно поставить в слот (места одинаковы во всех постах) или двигать свободно.</small>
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
