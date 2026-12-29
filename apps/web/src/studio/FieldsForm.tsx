import { DateFields } from "./DateFields";
import { noticeFields, initialDates, type DateLayout } from "@gp/core";
import { HighlightTools } from "./HighlightTools";
import { AssetImage } from "../components/AssetImage";
import { useEffect, useState, type ReactNode } from "react";
import { changeObject, objectForFormat, backgroundCrop, type BackgroundCrop, logoDecorKeys, accentColor, applicablePresets, BG_COLORS, BG_THEMES, clampDuration, DEFAULT_MOTION, isTranslatable, partnerIds, logoCornerOf, LOGO_MODES, LOGO_POSITIONS, themeAccent, themeOf, type AssetRef, type FieldDef, type ListValue, type LogoMode, type PostData, type Template, type TextValue } from "@gp/core";
import { CLOUD, STATIC, assetUrl, backgroundUrl, nativeThemeOf, translateReady, translateTexts } from "../api";
import { useAssets, useBrand } from "../context";
import { useToast } from "../toast";
import { AssetPicker } from "./AssetPicker";
import { DecorPanel, ExtrasPanel } from "./ExtrasPanel";
import { useObjectFormats, FxRows, LogRange, PlaceRows, type PlaceValue } from "./PlaceControls";
import { ColorDots } from "../components/ColorDots";
import { Section, Seg, Toggle } from "../components/ui";

const belowLabels = {
  tl: "Сразу под текстом слева", tr: "Сразу под текстом справа",
  bl: "Под текстом внизу слева", br: "Под текстом внизу справа",
};

type Update = (fn: (d: PostData) => PostData, opts?: { separate?: boolean }) => void;

interface Props {
  template: Template;
  data: PostData;
  update: Update;
  formatIds: string[];
  assetNames: Record<string, string | undefined>;
  assetCats: Record<string, string | undefined>;
}

const emptyRef = (): AssetRef => ({ assetId: null, scale: 1, dx: 0, dy: 0 });

function defaultDecoration(assetId: string | null, index: number): AssetRef {
  const ref = { ...emptyRef(), assetId };
  if (assetId && ["hnw-decor-1", "hnw-decor-2", "hnw-decor-4"].includes(assetId)) return ref;
  if (assetId === "hnw-decor-3" || assetId === "hnw-decor-6")
    return { ...ref, scale: 0.72, dx: 0.62, dy: -0.05 };
  if (assetId === "hnw-decor-5") return { ...ref, scale: 1.65, dx: 0.23, dy: 0.93 };
  if (assetId === "hnw-decor-7") return { ...ref, dx: -0.31, dy: 0.54 };
  return index % 2 ? { ...ref, dx: 0.48 } : ref;
}

function withDecorations(data: PostData, refs: AssetRef[]) {
  const fields = { ...data.fields };
  for (const key of logoDecorKeys(data)) delete fields[key];
  fields.logoDecor = refs[0] ?? emptyRef();
  refs.slice(1).forEach((ref, i) => { fields["logoDecor-" + (i + 1)] = ref; });
  return fields;
}

function Counter({ len, max }: { len: number; max?: number }) {
  if (!max) return null;
  return <small className={`counter ${len > max ? "over" : len > max * 0.9 ? "near" : ""}`}>{len}/{max}</small>;
}

export function FieldsForm({ template, data, update, formatIds, assetNames, assetCats }: Props) {
  const brand = useBrand();
  const { data: assets } = useAssets();
  const initialDecoration = (assetId: string | null, index: number): AssetRef => {
    const placement = assets?.find(asset => asset.id === assetId)?.logoPlacement;
    return { logoMask: "over", opacity: 1, ...(placement ? { assetId, ...placement } : defaultDecoration(assetId, index)) };
  };
  const toast = useToast();
  const [picker, setPicker] = useState<{ title: string; category: string; value: string | null; onPick: (id: string | null) => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [canTranslate, setCanTranslate] = useState(!STATIC && !CLOUD);
  useEffect(() => {
    if (CLOUD) void translateReady.then(setCanTranslate);
  }, []);

  const setField = (id: string, value: PostData["fields"][string]) =>
    update((d) => ({ ...d, fields: { ...d.fields, [id]: value } }));

  const textVal = (def: FieldDef): TextValue => (data.fields[def.id] as TextValue) ?? { ru: "", en: "" };
  const listVal = (def: FieldDef): ListValue => (data.fields[def.id] as ListValue) ?? { ru: [], en: [] };

  const notice = template.id === "service-notice";
  const fields = notice ? noticeFields(template.fields,data) : template.fields;
  const promo = template.id === "promo-offer" || notice;
  const [savedDates, setSavedDates] = useState<DateLayout>();
  const translatable = fields.filter((f) => isTranslatable(f) && !(promo && data.dates && f.id === "unit"));

  async function translate(from: "ru" | "en") {
    const to = from === "ru" ? "en" : "ru";
    const jobs: { id: string; kind: "text" | "list"; n: number }[] = [];
    const items: string[] = [];
    for (const def of translatable) {
      if (def.type === "list") {
        const src = listVal(def)[from].map((s) => s.trim()).filter(Boolean);
        if (src.length) {
          jobs.push({ id: def.id, kind: "list", n: src.length });
          items.push(...src);
        }
      } else {
        const src = textVal(def)[from].trim();
        if (src) {
          jobs.push({ id: def.id, kind: "text", n: 1 });
          items.push(src);
        }
      }
    }
    if (!items.length) return toast(`Нет текста на ${from.toUpperCase()} для перевода`, "error");
    setBusy(true);
    try {
      const { items: out } = await translateTexts(items, from);
      let i = 0;
      update((d) => {
        const fields = { ...d.fields };
        i = 0;
        for (const j of jobs) {
          const chunk = out.slice(i, i + j.n);
          i += j.n;
          if (j.kind === "list") fields[j.id] = { ...(fields[j.id] as ListValue), [to]: chunk };
          else fields[j.id] = { ...(fields[j.id] as TextValue), [to]: chunk[0] ?? "" };
        }
        return { ...d, fields };
      }, { separate: true });
      toast(`Переведено ${items.length} ${items.length === 1 ? "текст" : "текстов"}. Проверьте и поправьте при необходимости.`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  // Поля, которые в раскладках отрисовываются слоем «Объект»: у них есть режимы «В слот/Свободно»
  const objectFieldIds = new Set<string>();
  for (const map of [template.layouts, ...(template.compositions ?? []).map((c) => c.layouts)]) {
    for (const l of Object.values(map)) {
      for (const el of l?.elements ?? []) {
        if (el.type === "object") objectFieldIds.add(el.field);
        if (el.type === "image" && el.frameField) objectFieldIds.add(el.frameField);
      }
    }
  }

  const decorationKeys = template.profileLogo ? logoDecorKeys(data) : [];
  const decorations = decorationKeys.map(key => data.fields[key] as AssetRef);
  const removeDecoration = (index: number) =>
    update(d => ({ ...d, fields: withDecorations(d, decorations.filter((_, i) => i !== index)) }), { separate: true });

  const objectFormats = useObjectFormats(formatIds);
  const imageField = (def: FieldDef, index = -1) => {
    const base = (data.fields[def.id] as AssetRef | undefined) ?? emptyRef();
    const scope = objectFormats(def.id, base.byFormat, id => setField(def.id, changeObject(base, id, null)));
    const ref = objectForFormat(base, scope.id);
    const set = (patch: Partial<AssetRef>) => setField(def.id, changeObject(base, scope.id, patch));
    const isObject = def.type === "asset" && objectFieldIds.has(def.id);
    const showColor = !!ref.assetId && assetCats[ref.assetId] === "abstract";
    const placeVal: PlaceValue | undefined = ref.place ? { ...ref.place, front: ref.front, rotate: ref.rotate, opacity: ref.opacity, flip: ref.flip, color: ref.color } : undefined;
    const patchPlace = (p: Partial<PlaceValue>) => {
      const { slot, x, y, size, ...rest } = p;
      set({
        ...rest,
        place: { mode: ref.place!.mode, size: 0.6, ...ref.place, ...(slot !== undefined ? { slot } : {}), ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}), ...(size !== undefined ? { size } : {}) },
      });
    };
    return (
      <div className="ff" key={def.id} title={def.hint}>
        <div className="ff-head"><span className="ff-label">{def.label}{def.required && <b className="req"> *</b>}</span></div>
        {ref.assetId && scope.controls}
        <div className="asset-field">
          <button
            className="asset-slot"
            onClick={() =>
              setPicker({ title: def.label, category: def.category ?? "3d", value: ref.assetId, onPick: (id) => {
                if (index >= 0 && !id) removeDecoration(index);
                else if (id !== base.assetId) setField(def.id, index >= 0 ? initialDecoration(id, index) : { ...base, assetId: id, scale: 1, dx: 0, dy: 0, byFormat: undefined });
                setPicker(null);
              } })
            }
          >
            {ref.assetId ? <AssetImage id={ref.assetId} category={assetCats[ref.assetId]} /> : <em>Выбрать</em>}
          </button>
          <div className="asset-side">
            <strong>{ref.assetId ? assetNames[ref.assetId] ?? "Ассет не найден" : "Не выбрано"}</strong>
            {index >= 0 && ref.assetId && <button className="btn ghost small" onClick={() => removeDecoration(index)}>Убрать украшение</button>}
            {ref.assetId && !ref.place && (
              <>
                <LogRange label="Масштаб" inline value={ref.scale} min={0.2} max={index >= 0 ? 10 : 5} center={1} onChange={(scale) => set({ scale })} />
                <label className="slider"><span>Сдвиг X</span><input type="range" min={-1.5} max={1.5} step={0.01} value={ref.dx} onChange={(e) => set({ dx: Number(e.target.value) })} /></label>
                <label className="slider"><span>Сдвиг Y</span><input type="range" min={-1.5} max={1.5} step={0.01} value={ref.dy} onChange={(e) => set({ dy: Number(e.target.value) })} /></label>
                {!scope.id && <button className="btn ghost small" onClick={() => set(index >= 0 ? initialDecoration(ref.assetId, index) : { scale: 1, dx: 0, dy: 0 })}>Сбросить</button>}
              </>
            )}
          </div>
        </div>
        {ref.assetId && scope.resetButton}
        {index >= 0 && ref.assetId && <>
          <div className="logo-modes"><Seg value={ref.logoMask ?? "over"} options={[["over", "Поверх"], ["behind", "За лого"], ["inside", "Внутри лого"], ["cutout", "Вырезать"]]}
            title={ref.logoMask === "behind" ? "Объект расположен между фоном и логотипом." : ref.logoMask === "cutout" ? "Сквозь узор виден фон. На 100% вырез сквозной." :
              ref.logoMask === "inside" ? "Узор виден только на буквах знака." : "Украшение может выходить за края знака."}
            onChange={logoMask => set({ logoMask })} /></div>
          <div className="ff-head"><span className="ff-label">Интенсивность</span><span className="ff-value">{Math.round((ref.opacity ?? 1) * 100)}%</span></div>
          <input type="range" min={0} max={1} step={0.01} aria-label={"Интенсивность · " + def.label}
            value={ref.opacity ?? 1} onChange={e => set({ opacity: Number(e.target.value) })} />
        </>}
        {isObject && ref.assetId && (
          <>
            <Seg
              title={template.id === "events-team" && def.id === "field3" ? "Срезы закреплены у краёв холста. Целые рамки по умолчанию стоят по центру области фото." : undefined}
              value={ref.place ? ref.place.mode : "layout"}
              options={[["layout", "По раскладке"], ["slot", "В слот"], ["free", "Свободно"]]}
              onChange={(v) =>
                set(
                  v === "layout"
                    ? { place: undefined }
                    : v === "slot"
                      ? { place: { mode: "slot", slot: ref.place?.slot ?? "br", size: ref.place?.size ?? 0.6 } }
                      : { place: { mode: "free", x: ref.place?.x ?? 0.5, y: ref.place?.y ?? 0.7, size: ref.place?.size ?? 0.6 } },
                )
              }
            />
            {placeVal ? (
              <PlaceRows v={placeVal} patch={patchPlace} showColor={showColor} showFront />
            ) : (
              <>
                {showColor && <ColorDots value={ref.color} onChange={(color) => set({ color })} />}
                <FxRows v={ref} patch={(p) => set(p)} />
              </>
            )}
          </>
        )}
      </div>
    );
  };

  const PRODUCT_LABELS: Record<string, string> = { sdk: "SDK", backend: "Бэкенд", distribution: "Дистрибуция", whiteLabel: "White Label" };
  const motionCfg = brand.motion ?? DEFAULT_MOTION;
  const motionDefs = applicablePresets(template, motionCfg);
  const motionOn = (data.motion?.presets ?? []).filter((id) => motionDefs.some((p) => p.id === id));
  const motionDuration = clampDuration(motionCfg, data.motion?.duration ?? motionCfg.duration.default);
  const setMotion = (patch: Partial<NonNullable<PostData["motion"]>>) =>
    update((d) => ({ ...d, motion: { presets: [], duration: motionCfg.duration.default, loop: false, ...(d.motion ?? {}), ...patch } }), { separate: patch.presets !== undefined });
  const toggleMotion = (id: string) =>
    update(
      (d) => {
        const cur = d.motion?.presets ?? [];
        const presets = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
        return { ...d, motion: { duration: motionCfg.duration.default, loop: false, ...(d.motion ?? {}), presets } };
      },
      { separate: true },
    );

  const accents: [string, string][] = [
    ["primary", "Основной"],
    ...Object.keys(brand.tokens.colors.product).map((k): [string, string] => [k, PRODUCT_LABELS[k] ?? k]),
    ["white", "Белый"],
    ["black", "Чёрный"],
  ];
  const hasLogo = !template.profileLogo && Object.values(template.layouts).some((l) => l?.elements.some((e) => e.type === "logo"));
  const hasCard = Object.values(template.layouts).some((l) => l?.elements.some((e) => e.type === "card"));
  const glassOn = data.glassOn !== false;
  const solid = !!template.solidBg;
  const theme = themeOf(data);
  const nativeTheme = nativeThemeOf(data.backgroundAssetId);
  const canAdapt = solid && !!nativeTheme;

  /** Цвет текста одного раздела: по шаблону, белый, серый, чёрный, акцент или свой */
  const colorRow = (def: { id: string }) => {
    const cur = data.colors?.[def.id] ?? "auto";
    const setColor = (v: string) =>
      update(
        (d) => {
          const colors = { ...(d.colors ?? {}) };
          if (v === "auto") delete colors[def.id];
          else colors[def.id] = v;
          return { ...d, colors: Object.keys(colors).length ? colors : undefined };
        },
        { separate: true },
      );
    const opts: [string, string, string][] = [
      ["text", solid ? "Основной" : "Белый", solid ? theme.text : "#FFFFFF"],
      ["textMuted", "Серый", solid ? theme.textMuted : brand.tokens.colors.textMuted],
      ["black", "Чёрный", "#000000"],
      ["accent", "Акцентный", solid ? themeAccent(brand.tokens, theme) : accentColor(brand.tokens, data.accent)],
    ];
    const custom = /^#[0-9a-f]{6}$/i.test(cur);
    return (
      <div className="fcolors" title="Цвет текста">
        <button className={`dot auto ${cur === "auto" ? "on" : ""}`} title="Цвет как в шаблоне" aria-label="Цвет как в шаблоне" onClick={() => setColor("auto")}>A</button>
        {opts.map(([k, label, hex]) => (
          <button key={k} className={`dot ${cur === k ? "on" : ""}`} title={label} aria-label={label} style={{ background: hex }} onClick={() => setColor(k)} />
        ))}
        <label className={`dot custom ${custom ? "on" : ""}`} title="Свой цвет" style={custom ? { background: cur } : undefined}>
          <input type="color" value={custom ? cur : "#ffffff"} onChange={(e) => setColor(e.target.value.toUpperCase())} />
        </label>
      </div>
    );
  };

  const partners = partnerIds(data);
  const badgeMode = data.logoMode === "hang";
  const badgeLabels = data.badgePosition === "above"
    ? { ...belowLabels, tl: "Над текстом слева", tr: "Над текстом справа" }
    : belowLabels;
  const activeCorner = badgeMode ? (data.badgeCorner ?? "tl") : logoCornerOf(data);
  function setPartners(ids: string[]) {
    const partnerLogos = [...new Set(ids)];
    update(d => ({ ...d, partnerLogos, partnerLogo: partnerLogos[0] ?? null }), { separate: true });
  }
  function pickPartner(index: number) {
    setPicker({ title: "Логотип партнёра", category: "logos", value: partners[index] ?? null, onPick: id => {
      if (id && partners.includes(id) && partners[index] !== id) {
        toast("Этот логотип уже добавлен", "error");
        return;
      }
      const next = [...partners];
      next.splice(index, 1, ...(id ? [id] : []));
      setPartners(next);
      setPicker(null);
    } });
  }

  const head = (label: string, required?: boolean, right?: ReactNode) => (
    <div className="ff-head">
      <span className="ff-label">{label}{required && <b className="req"> *</b>}</span>
      {right}
    </div>
  );
  const [selectedBgFormat, selectBgFormat] = useState("");
  const bgFormats = brand.formats.items.filter(f => formatIds.includes(f.id));
  const bgFormat = template.profileLogo
    ? bgFormats.find(f => f.id === selectedBgFormat) ?? bgFormats[0]
    : bgFormats.find(f => f.id === selectedBgFormat);
  const crop = backgroundCrop(data, bgFormat?.id);
  const bgScale = Math.max(1, Math.min(3, crop.bgScale));
  const setBg = (patch: Partial<BackgroundCrop>, separate = false) => update(d => {
    if (!bgFormat) return { ...d, ...patch };
    const next = { ...backgroundCrop(d, bgFormat.id), ...patch };
    return { ...d, profileBackgrounds: { ...d.profileBackgrounds, [bgFormat.id]: next } };
  }, separate ? { separate: true } : undefined);
  const dropBg = () => update((d) => ({ ...d, backgroundAssetId: null, profileBackgrounds: undefined }), { separate: true });
  const resetBg = () => update((d) => {
    if (!bgFormat) return { ...d, bgScale: undefined, bgDx: undefined, bgDy: undefined };
    if (!template.profileLogo) {
      const { [bgFormat.id]: _drop, ...rest } = d.profileBackgrounds ?? {};
      return { ...d, profileBackgrounds: Object.keys(rest).length ? rest : undefined };
    }
    return { ...d, profileBackgrounds: { ...d.profileBackgrounds, [bgFormat.id]: { bgScale: 1, bgDx: 0, bgDy: 0 } } };
  }, { separate: true });
  const bgEffect = data.bgStyle ?? brand.tokens.effects.background ?? "glow";

  return (
    <div className="fields">
      <Section id="content" title={template.profileLogo ? "Тема" : "Содержание"}>
        {template.profileLogo && <div className="ff" title="Украшения меняются вместе с логотипом. Аватар скачивается квадратным.">
          <div className="row wrap">
            <button className="btn" onClick={() => update(d => ({
              ...d, backgroundAssetId: "hnw-bg-6", autoBackground: true, bgColor: "dark",
              profileBackgrounds: undefined, bgScale: 1.41, bgDx: 0.76, bgDy: -0.19, fields: withDecorations(d, [initialDecoration("hnw-decor-4", 0), initialDecoration("hnw-decor-6", 1)])
            }), { separate: true })}>Новый год</button>
            {assets?.some(a => a.id === "hnw-decor-19" && a.status === "approved") && <button className="btn" onClick={() => update(d => ({
              ...d, backgroundAssetId: "hnw-bg-17", autoBackground: true,
              profileBackgrounds: undefined, bgScale: 1, bgDx: 0, bgDy: 0,
              fields: withDecorations(d, [initialDecoration("hnw-decor-19", 0), { ...initialDecoration("hnw-decor-1", 1), scale: 1.12, dx: 0.095, dy: -0.01 }])
            }), { separate: true })}>Шар и снежинки</button>}
            <button className="btn ghost" onClick={() => update(d => ({
              ...d, backgroundAssetId: null, profileBackgrounds: undefined, bgScale: 1, bgDx: 0, bgDy: 0, fields: withDecorations(d, [])
            }), { separate: true })}>Убрать фон и украшения</button>
          </div>
        </div>}
        {template.profileLogo && <div className="ff" title="Нажмите на процент для сброса. При увеличении проверьте края по направляющим.">
          {head("Масштаб логотипа")}
          {brand.formats.items.filter(f => template.formats.includes(f.id)).map(f => {
            const scale = Math.round((data.profileScales?.[f.id] ?? 1) * 100);
            const change = (v: number) => update(d => ({ ...d, profileScales: { ...d.profileScales, [f.id]: v / 100 } }));
            return <div className="slider" style={{gridTemplateColumns:"106px minmax(0, 1fr) 54px"}} key={f.id}>
              <span>{f.title}</span>
              <input aria-label={"Масштаб логотипа · " + f.title} type="range" min={30} max={f.id === "avatar" ? 130 : 160} step={1} value={scale} onChange={e => change(Number(e.target.value))} />
              <button type="button" className="btn ghost small" style={{minWidth: 54}} title="Сбросить до 100%" onClick={() => change(100)}>{scale}%</button>
            </div>;
          })}
        </div>}
        {canTranslate && translatable.length > 0 && (
          <div className="ff ff-inline">
            <span className="ff-label">{busy ? "Перевожу…" : "Перевод"}</span>
            <div className="segs fixed">
              <button disabled={busy} onClick={() => translate("ru")}>RU → EN</button>
              <button disabled={busy} onClick={() => translate("en")}>EN → RU</button>
            </div>
          </div>
        )}

        {fields.map((def) => {
          if (template.profileLogo && def.id === "logoDecor") return <div key={def.id} className="ff">
            {decorationKeys.map((id, i) => imageField({ ...def, id, label: "Украшение " + (i + 1), hint: undefined }, i))}
            <button className="btn" onClick={() => setPicker({
              title: "Добавить украшение", category: "abstract", value: null,
              onPick: id => {
                if (id) update(d => ({ ...d, fields: withDecorations(d, [...decorations, initialDecoration(id, decorations.length)]) }), { separate: true });
                setPicker(null);
              }
            })}>+ Добавить украшение</button>
          </div>;
          if (template.id === "events-team" && def.id === "field3" && data.composition === "full") {
            return <div key={def.id}>
              <Toggle label="Рамка для фото" checked={!!data.bottomFrame}
                onChange={bottomFrame => update(d => ({...d, bottomFrame}), {separate:true})} />
              {data.bottomFrame && imageField(def)}
            </div>;
          }
          if (def.type === "asset" || def.type === "photo") return imageField(def);

          if (def.type === "select") {
            return (
              <div className="ff" key={def.id}>
                {head(def.label)}
                <Seg value={data.fields[def.id] as string} options={(def.options ?? []).map((o) => [o.id, o.label.ru])} onChange={(id) => setField(def.id, id)} />
              </div>
            );
          }

          const offer = promo && (def.id === "value" || def.id === "date");
          if (promo && data.dates && def.id === "unit") return null;
          const single = !isTranslatable(def);
          const langs = single ? (["ru"] as const) : (["ru", "en"] as const);
          return (
            <div className="ff" key={def.id} title={def.hint}>
              {offer && <Seg value={data.dates ? "dates" : "offer"} options={[["offer",notice ? (data.fields.value ? "Число и подпись" : "Дата или сервис") : "Оффер или цифра"],["dates","Даты"]]}
                onChange={mode => {
                  if (data.dates) setSavedDates(data.dates);
                  const dates = mode === "dates" ? data.dates ?? savedDates ?? initialDates(data) : undefined;
                  update(d => ({...d, dates}), {separate:true});
                }} />}
              {offer && ((notice && !data.fields.value) || data.dates) && <>
                {head("Расположение даты")}
                <Seg value={data.dateLayout ?? "auto"} options={[["auto","Авто"],["compact","Компактно"],["template","По шаблону"]]}
                  title="Авто — под заголовком с учётом модели. Компактно — меньше размер и отступ. По шаблону — исходная раскладка."
                  onChange={dateLayout => update(d => ({...d, dateLayout}), {separate:true})} />
              </>}
              {offer && data.dates ? <>
                {head("Числа", false, colorRow(def))}
                {head("Месяцы", false, colorRow({id:"unit"}))}
                <DateFields dates={data.dates} change={dates => update(d => ({...d,dates}))} />
              </> : <>
              {head(def.label, def.required, colorRow(def))}
              <div className={single ? "" : "lang-cols"}>
                {langs.map((lang) => {
                  const tag = (count: ReactNode) =>
                    (!single || count) && (
                      <div className="lang-top">
                        {!single ? <em className="lang-tag">{lang.toUpperCase()}</em> : <span />}
                        {count}
                      </div>
                    );
                  if (def.type === "list") {
                    const items = listVal(def)[lang];
                    const updateItems = (value: string) => setField(def.id, {
                      ...listVal(def),
                      [lang]: value.split("\n").map(item => item.replaceAll("\u2028", "\n")),
                    });
                    return (
                      <div key={lang} className="lang-col">
                        {tag(<Counter len={items.filter((s) => s.trim()).length} max={def.maxItems} />)}
                        <textarea
                          rows={Math.min(8, Math.max(4, items.length + 1))}
                          value={items.map(item => item.replaceAll("\n", "\u2028")).join("\n")}
                          onKeyDown={(e) => {
                            if (e.key !== "Enter" || !e.shiftKey || e.nativeEvent.isComposing) return;
                            e.preventDefault();
                            const input = e.currentTarget;
                            input.setRangeText("\u2028", input.selectionStart, input.selectionEnd, "end");
                            updateItems(input.value);
                          }}
                          placeholder="Каждый пункт с новой строки"
                          onChange={(e) => updateItems(e.target.value)}
                        />
                      </div>
                    );
                  }
                  const val = textVal(def)[lang] ?? "";
                  const onChange = (v: string) => setField(def.id, { ...textVal(def), [lang]: v });
                  return (
                    <div key={lang} className="lang-col">
                      {tag(<Counter len={val.length} max={def.maxChars} />)}
                      {def.type === "textarea" ? (
                        <textarea data-lang={lang} rows={3} value={val} onChange={(e) => onChange(e.target.value)} />
                      ) : (
                        <textarea data-lang={lang} className="short-text" aria-label={def.label + " · " + lang.toUpperCase()} rows={2} value={val} onChange={(e) => onChange(e.target.value)} />
                      )}
                    </div>
                  );
                })}
              </div>
              {def.type !== "list" && <HighlightTools field={def.id} style={data.highlightStyles?.[def.id] ?? "color"} change={update} />}
              {def.id === "title" && <div className="title-size">
                <span className="ff-label">Размер заголовка</span>
                <Seg value={String(data.titleStep ?? 0)} options={[["-1", "Меньше"], ["0", "Стандарт"], ["1", "Больше"]]}
                  onChange={(v) => update((d) => ({ ...d, titleStep: (Number(v) || undefined) as -1 | 1 | undefined }), { separate: true })} />
              </div>}
              </>}
            </div>
          );
        })}
      </Section>

      <Section id="look" title="Оформление">
        {template.compositions && template.compositions.length > 1 && (
          <div className="ff">
            {head("Композиция")}
            <Seg
              value={data.composition ?? template.compositions[0].id}
              options={template.compositions.map((c): [string, string] => [c.id, template.id === "events-team" && c.id === "full" ? "Текст снизу" : c.title])}
              onChange={(id) => update((d) => ({ ...d, composition: id }), { separate: true })}
            />
          </div>
        )}

        {solid && (
          <div className="ff">
            {head("Цвет фона")}
            <div className="accent-dots">
              {BG_COLORS.map((k) => (
                <button
                  key={k}
                  className={`dot big ${theme.id === k ? "on" : ""}`}
                  title={BG_THEMES[k].title}
                  aria-label={BG_THEMES[k].title}
                  style={{ background: BG_THEMES[k].bg }}
                  onClick={() => update((d) => ({ ...d, bgColor: k, autoBackground: canAdapt ? d.autoBackground ?? true : d.autoBackground }), { separate: true })}
                />
              ))}
            </div>
          </div>
        )}

        <div className="ff">
          {head(solid ? "Картинка на фоне" : "Фон")}
          <div className="asset-field">
            <button
              className="asset-slot wide"
              onClick={() =>
                setPicker({ title: "Фон", category: template.visual.background.category, value: data.backgroundAssetId, onPick: (id) => { update((d) => ({ ...d, ...(id !== d.backgroundAssetId ? { profileBackgrounds: undefined, bgScale: undefined, bgDx: undefined, bgDy: undefined } : {}), backgroundAssetId: id, autoBackground: solid && !!nativeThemeOf(id) }), { separate: true }); setPicker(null); } })
              }
            >
              {data.backgroundAssetId ? <img src={backgroundUrl(data,true)} alt="" /> : <em>{solid ? "Без картинки" : "Фон бренда"}</em>}
            </button>
            <div className="asset-side">
              <strong>{data.backgroundAssetId ? (canAdapt && data.autoBackground ? assetNames[data.backgroundAssetId]?.replace(/ · (светлый|тёмный)$/, "") : assetNames[data.backgroundAssetId]) ?? "Ассет не найден" : solid ? `Однотонный: ${theme.title.toLowerCase()}` : bgEffect === "glow" ? "Лучи бренда" : bgEffect === "blobs" ? "Пятна бренда" : "Однотонный"}</strong>
              {data.backgroundAssetId && <button className="btn ghost small" onClick={dropBg}>Убрать картинку</button>}
            </div>
          </div>
        </div>

        {canAdapt && <Toggle label="Подбирать тему фона" checked={!!data.autoBackground}
          hint={data.autoBackground && theme.id !== "green"
            ? "Сейчас " + (theme.id === "light" ? "светлая" : "тёмная") + " версия. Выберите белый или чёрный цвет фона выше."
            : "При включении фон меняется вместе с цветом поста. Для зелёного остаётся оригинал."}
          onChange={v => update(d => ({ ...d, autoBackground:v }), {separate:true})} />}
        {data.backgroundAssetId && (
          <Toggle label="Авто-контраст текста" checked={data.autoContrast !== false}
            onChange={v => update(d => ({ ...d, autoContrast:v }), {separate:true})} />
        )}
        {data.backgroundAssetId && (
          <div className="ff">
            {(bgFormat || !template.profileLogo) && <>
              {head("Фон по форматам")}
              <div className="chips">
                {!template.profileLogo && <button type="button" className={!bgFormat ? "chip on" : "chip"}
                  aria-pressed={!bgFormat} onClick={() => selectBgFormat("")}>Общий</button>}
                {bgFormats.map(f => <button key={f.id} type="button" className={bgFormat?.id === f.id ? "chip on" : "chip"}
                  aria-pressed={bgFormat?.id === f.id} onClick={() => selectBgFormat(f.id)}>{f.title}{!template.profileLogo && data.profileBackgrounds?.[f.id] && <i className="chip-dot" />}</button>)}
              </div>
            </>}
            <div className="ff-head">
              <span className="ff-label">Масштаб фона</span>
              <span className="ff-value">{Math.round(bgScale * 100)}%</span>
            </div>
            <input type="range" min={1} max={3} step={0.01} aria-label="Масштаб фона" value={bgScale} onChange={(e) => setBg({ bgScale: Number(e.target.value) })} />
            {(bgFormat || bgScale > 1.001) && (
              <>
                <div className="bg-shift" title="Сдвиг доступен по осям, где фон выходит за края. Для сдвига по обеим осям увеличьте масштаб.">
                  <div className="ff">
                    <div className="ff-head"><span className="ff-label">Сдвиг по горизонтали</span></div>
                    <input type="range" min={-1} max={1} step={0.01} aria-label="Сдвиг фона X" value={crop.bgDx} onChange={(e) => setBg({ bgDx: Number(e.target.value) })} />
                  </div>
                  <div className="ff">
                    <div className="ff-head"><span className="ff-label">Сдвиг по вертикали</span></div>
                    <input type="range" min={-1} max={1} step={0.01} aria-label="Сдвиг фона Y" value={crop.bgDy} onChange={(e) => setBg({ bgDy: Number(e.target.value) })} />
                  </div>
                </div>
                <button className="btn ghost small" onClick={resetBg}>
                  {bgFormat ? "Сбросить фон · " + bgFormat.title : "Сбросить масштаб"}
                </button>
              </>
            )}
          </div>
        )}

        {!solid && !data.backgroundAssetId && (
          <div className="ff">
            {head("Эффект фона")}
            <Seg
              value={bgEffect}
              options={[["blobs", "Пятна"], ["glow", "Лучи"], ["none", "Без эффекта"]]}
              onChange={(id) => update((d) => ({ ...d, bgStyle: id as "blobs" | "glow" | "none" }), { separate: true })}
            />
          </div>
        )}

        {template.accent && (
          <div className="ff">
            {head("Акцентный цвет")}
            <div className="accent-dots">
              {accents.map(([k, label]) => (
                <button
                  key={k}
                  className={`dot big ${data.accent === k ? "on" : ""}`}
                  title={label}
                  aria-label={label}
                  style={{ background: accentColor(brand.tokens, k) }}
                  onClick={() => update((d) => ({ ...d, accent: k }), { separate: true })}
                />
              ))}
            </div>
          </div>
        )}

        {(template.alignOptions?.length ?? 0) > 1 && (
          <div className="ff">
            {head("Выравнивание текста")}
            <Seg
              value={data.align ?? template.defaultAlign ?? "left"}
              options={template.alignOptions!.map((a) => [a, a === "left" ? "Слева" : a === "right" ? "Справа" : "По центру"])}
              onChange={(a) => update((d) => ({ ...d, align: a as PostData["align"] }), { separate: true })}
            />
          </div>
        )}

        {template.mirrorable && (
          <div className="ff" title="Зеркалит широкий формат и шапку письма. В квадрате, портрете и сторис ничего не меняется">
            {head("Расположение")}
            <Seg
              value={data.mirror === false ? "left" : "right"}
              options={[["left", "Объект слева"], ["right", "Объект справа"]]}
              onChange={(v) => update((d) => ({ ...d, mirror: v === "right" }), { separate: true })}
            />
          </div>
        )}

        {hasLogo && <Toggle label="Логотип" hint="Фирменный знак GamePush" checked={data.logoOn !== false} onChange={(v) => update((d) => ({ ...d, logoOn: v }), { separate: true })} />}

        {solid && hasLogo && (data.logoOn !== false || partners.length > 0) && (
          <div className="ff">
            {head("Размещение логотипов")}
            <Seg
              value={data.logoMode ?? "inline"}
              options={LOGO_MODES.map((m) => [m.id, m.title] as [LogoMode, string])}
              onChange={(v) => update((d) => ({ ...d, logoMode: v }), { separate: true })}
            />
            {badgeMode && <>
              <Seg
                value={data.badgeLayout ?? "column"}
                options={[["column", "Столбиком"], ["row", "В линию"]]}
                onChange={(v) => update(d => ({ ...d, badgeLayout: v }), { separate: true })}
              />
              <Seg
                value={data.badgePosition ?? "below"}
                options={[["below", "Под текстом"], ["above", "Над текстом"]]}
                onChange={(v) => update(d => ({
                  ...d, badgePosition: v,
                  badgeCorner: v === "above" && d.badgeCorner?.startsWith("b")
                    ? (d.badgeCorner === "br" ? "tr" : "tl") : d.badgeCorner,
                }), { separate: true })}
              />
            </>}
            <div className="corner-grid" role="radiogroup" aria-label={badgeMode ? "Положение плашек" : "Угол логотипа"} title={badgeMode ? undefined : "Сверху знак выровнен по заглавным буквам. Заголовок учитывает место для логотипов."}>
              {LOGO_POSITIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={activeCorner === p.id}
                  className={activeCorner === p.id ? "on" : ""}
                  aria-label={badgeMode ? badgeLabels[p.id] : p.title}
                  title={badgeMode ? badgeLabels[p.id] : p.title}
                  onClick={() => update(d => badgeMode
                    ? { ...d, badgeCorner: p.id, badgePosition: p.id.startsWith("b") ? "below" : d.badgePosition }
                    : { ...d, logoPos: p.id }, { separate: true })}
                />
              ))}
            </div>
          </div>
        )}

        {hasLogo && (
          <div className="ff">
            {head("Логотипы партнёров")}
            {partners.map((id, i) => (
              <div className="asset-field" key={id}>
                <button className="asset-slot wide" aria-label={"Заменить логотип " + (i + 1)} onClick={() => pickPartner(i)}>
                  <img src={assetUrl(id)} alt="" />
                </button>
                <div className="asset-side">
                  <strong>{assetNames[id] ?? "Ассет не найден"}</strong>
                  <button className="btn ghost small" onClick={() => setPartners(partners.filter(p => p !== id))}>Убрать</button>
                </div>
              </div>
            ))}
            <button className="btn" onClick={() => pickPartner(partners.length)}>Добавить логотип партнёра</button>
          </div>
        )}

        {!solid && <Toggle label="Зерно" hint="Плёночная фактура поверх всего поста" checked={data.grainOn !== false} onChange={(v) => update((d) => ({ ...d, grainOn: v }), { separate: true })} />}
      </Section>

      <DecorPanel template={template} data={data} update={update} formatIds={formatIds} assetNames={assetNames} assetCats={assetCats} />
      {solid && <ExtrasPanel template={template} data={data} update={update} formatIds={formatIds} assetNames={assetNames} assetCats={assetCats} />}

      {hasCard && (
        <Section
          id="glass"
          title="Стекло"
          meta={glassOn ? undefined : "выкл."}
          aside={<input type="checkbox" className="sw" aria-label="Стеклянная карточка" checked={glassOn} onChange={(e) => update((d) => ({ ...d, glassOn: e.target.checked }), { separate: true })} />}
        >
          {glassOn && (
            <>
              <div className="ff">
                {head("Вид рамки")}
                <Seg
                  value={data.glassStyle ?? "classic"}
                  options={[["slab", "Толстое (плита)"], ["classic", "Тонкое (классика)"]]}
                  onChange={(id) => update((d) => ({ ...d, glassStyle: id as "slab" | "classic" }), { separate: true })}
                />
              </div>
              <div className="ff">
                {head("Тон")}
                <Seg
                  value={data.glassTone ?? "clear"}
                  options={[["clear", "Прозрачное"], ["dark", "Тёмное"], ["light", "Светлое"]]}
                  onChange={(id) => update((d) => ({ ...d, glassTone: id as "clear" | "dark" | "light" }), { separate: true })}
                />
              </div>
              <div className="ff">
                {head("Материал")}
                <Seg
                  value={data.glass ?? null}
                  options={[[null, "Как в шаблоне"], ["frosted", "Матовое"], ["fluted", "Рифлёное"]]}
                  onChange={(id) => update((d) => ({ ...d, glass: id as PostData["glass"] }), { separate: true })}
                />
              </div>
            </>
          )}
        </Section>
      )}

      {!STATIC && !CLOUD && motionDefs.length > 0 && (
        <Section id="motion" title="Анимация" defaultOpen={false} meta={motionOn.length ? `${motionOn.length} вкл.` : "выкл."}>
          <div className="fx-tiles">
            {motionDefs.map((p) => (
              <button key={p.id} className={`fx-tile ${motionOn.includes(p.id) ? "on" : ""}`} title={p.description} aria-pressed={motionOn.includes(p.id)} onClick={() => toggleMotion(p.id)}>
                {p.title}
              </button>
            ))}
          </div>
          {motionOn.length > 0 ? (
            <>
              <div className="ff">
                <div className="ff-head">
                  <span className="ff-label">Длительность</span>
                  <span className="ff-value">{motionDuration.toFixed(1)} с</span>
                </div>
                <input type="range" min={motionCfg.duration.min} max={motionCfg.duration.max} step={0.5} value={motionDuration} onChange={(e) => setMotion({ duration: Number(e.target.value) })} />
              </div>
              <Toggle label="Зациклить" hint="В конце появления плавно гаснут, и ролик можно крутить по кругу. Видео (MP4, WebM, GIF) выгружается в окне «Экспорт»." checked={data.motion?.loop ?? false} onChange={(v) => setMotion({ loop: v })} />
            </>
          ) : null}
        </Section>
      )}

      {picker && <AssetPicker {...picker} formatIds={formatIds} onClose={() => setPicker(null)} />}
    </div>
  );
}
