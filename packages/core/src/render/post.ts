import { slugify } from "./typograph";
import type { AssetRef, FieldDef, ListValue, PostData, Template, TextValue } from "./types";

function exampleFor(def: FieldDef): TextValue | ListValue | AssetRef | string | undefined {
  const ex = def.example;
  switch (def.type) {
    case "text":
    case "textarea": {
      const ru = typeof ex === "object" ? String(ex.ru) : typeof ex === "string" ? ex : "";
      const en = typeof ex === "object" ? String(ex.en) : typeof ex === "string" ? ex : "";
      return { ru, en };
    }
    case "list": {
      const ru = typeof ex === "object" && Array.isArray(ex.ru) ? ex.ru : [];
      const en = typeof ex === "object" && Array.isArray(ex.en) ? ex.en : [];
      return { ru, en };
    }
    case "select":
      return typeof ex === "string" ? ex : def.options?.[0]?.id;
    case "asset":
    case "photo":
      return { assetId: null, scale: 1, dx: 0, dy: 0 };
  }
}

/** Новый пост: поля заполнены примерами из шаблона, чтобы сразу было что смотреть. */
export function defaultPostData(template: Template): PostData {
  const fields: PostData["fields"] = {};
  for (const def of template.fields) fields[def.id] = exampleFor(def);
  // Плоский фон: чёрный по умолчанию, без эффектов, стекла и зерна
  if (template.solidBg) return { fields, backgroundAssetId: null, accent: "primary", align: null, bgColor: "dark", bgStyle: "none", glassOn: false, grainOn: false };
  return { fields, backgroundAssetId: null, accent: "primary", align: null };
}

/** При смене шаблона переносим то, что совпадает по id и типу. */
export function carryOverData(old: PostData, from: Template, to: Template): PostData {
  // Общая раскладка дат: при смене категории сохраняем все слои, цвета и подписи.
  if ((from.id === "promo-offer" && to.id === "service-notice") ||
      (from.id === "service-notice" && to.id === "promo-offer" && (old.dates || old.fields.value))) {
    return {...old, fields:{...old.fields}};
  }
  const next = defaultPostData(to);
  for (const def of to.fields) {
    const prev = from.fields.find((f) => f.id === def.id);
    if (prev && prev.type === def.type && old.fields[def.id] !== undefined) next.fields[def.id] = old.fields[def.id];
  }
  if (old.composition && to.compositions?.some((c) => c.id === old.composition)) next.composition = old.composition;
  next.backgroundAssetId = old.backgroundAssetId;
  next.autoBackground = old.autoBackground;
  next.bgScale = old.bgScale;
  next.bgDx = old.bgDx;
  next.bgDy = old.bgDy;
  next.autoContrast = old.autoContrast;
  next.titleStep = old.titleStep;
  next.accent = old.accent;
  next.bgStyle = old.bgStyle;
  next.glass = old.glass;
  next.glassOn = old.glassOn;
  next.glassTone = old.glassTone;
  next.glassStyle = old.glassStyle;
  // Анимацию переносим, оставляя только пресеты, которые есть у нового шаблона
  if (old.motion) next.motion = { ...old.motion, presets: old.motion.presets.filter((id) => !to.motion || to.motion.includes(id)) };
  next.grainOn = old.grainOn;
  next.logoOn = old.logoOn;
  next.profileBackgrounds = old.profileBackgrounds;
  if (from.profileLogo && to.profileLogo) {
    next.profileScales = old.profileScales;
    for (const key of Object.keys(old.fields)) {
      if (/^logoDecor-\d+$/.test(key)) next.fields[key] = old.fields[key];
    }
  }
  next.logoMode = old.logoMode;
  next.example = old.example;
  next.partnerLogo = old.partnerLogo;
  next.partnerLogos = old.partnerLogos?.slice();
  next.badgeCorner = old.badgeCorner;
  next.badgeLayout = old.badgeLayout;
  next.badgePosition = old.badgePosition;
  next.logoPos = old.logoPos;
  if (to.mirrorable) next.mirror = old.mirror;
  // Цвета текста переносим только для полей, которые есть и в новом шаблоне
  if (old.highlightStyles) {
    next.highlightStyles = Object.fromEntries(Object.entries(old.highlightStyles).filter(([id]) => to.fields.some(f => f.id === id)));
  }
  if (old.colors) {
    const kept = Object.fromEntries(Object.entries(old.colors).filter(([id]) => to.fields.some((f) => f.id === id)));
    if (Object.keys(kept).length) next.colors = kept;
  }
  if (to.solidBg) {
    // Плоский фон: цвет сохраняем, остальное как по умолчанию у такого шаблона
    const base = defaultPostData(to);
    Object.assign(next, { accent: "primary", bgStyle: base.bgStyle, glassOn: false, grainOn: false, bgColor: old.bgColor ?? "dark" });
  }
  return next;
}

export function exportFileName(postName: string, formatId: string, lang: string, scale: number, ext: string): string {
  return `${slugify(postName)}_${formatId}_${lang}${scale > 1 ? `@${scale}x` : ""}.${ext}`;
}

/** Название поста по умолчанию берём из заголовка. */
export function postTitle(template: Template, data: PostData): string {
  const first = template.fields.find((f) => f.type === "text");
  const v = first ? (data.fields[first.id] as TextValue | undefined) : undefined;
  return (v?.ru || v?.en || template.title).replace(/\*/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
}
