import type { FormatItem, LogoMask } from "../library";
import type { BrandTokens } from "../tokens";
import type { MotionConfig, PostMotion } from "./motion";

export type Lang = "ru" | "en";
export const LANGS: Lang[] = ["ru", "en"];

export type LayoutClass = "square" | "tall" | "wide" | "banner";

/** Прямоугольник в долях родителя (0..1). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FieldOption {
  id: string;
  label: { ru: string; en: string };
}

export type FieldType = "text" | "textarea" | "select" | "asset" | "photo" | "list";

export interface FieldDef {
  id: string;
  label: string;
  type: FieldType;
  maxChars?: number;
  /** Для list: максимум пунктов и символов в пункте */
  maxItems?: number;
  required?: boolean;
  /** По умолчанию true для text/textarea/list. false: одно значение для обоих языков */
  translatable?: boolean;
  options?: FieldOption[];
  /** Для asset/photo: категория библиотеки */
  category?: string;
  hint?: string;
  example?: { ru: string | string[]; en: string | string[] } | string;
}

export interface TextItem {
  /** Поле с текстом или списком */
  field: string;
  role: "display" | "text" | "mono";
  weight?: number;
  /** Размеры в долях ширины формата */
  size: { max: number; min: number };
  /** Ключ палитры (text, textMuted, primary, accent, bg) или HEX */
  color: string;
  maxLines?: number;
  lineHeight?: number;
  /** Отступ после блока в долях ширины формата */
  gapAfter?: number;
}

export type Element =
  | { type: "card"; box: Box; glass: "frosted" | "fluted"; radius: "s" | "m" | "l" | "xl"; /** Высота карточки по тексту внутри неё, без пустого места; box задаёт максимум */ fit?: "content"; /** К какому краю box прижать укороченную карточку */ anchor?: "top" | "middle" | "bottom" }
  | { type: "object"; field: string; box: Box; parent?: "card"; anchor?: "center" | "bottom" | "bottom-right"; /** box считается от всего холста, а не от безопасной зоны: объект может выходить за край */ abs?: boolean; /** id поля-картинки: фото встаёт «под» рамку и видно на месте розового экрана ассета */ photoField?: string; /** false: в сторис не растягивать объект на всё свободное место под заголовком */ storyFill?: boolean }
  | { type: "photo"; field: string; box: Box; parent?: "card"; ring?: boolean }
  /** Картинка во всю рамку (cover) со скруглёнными углами: скриншот, мем */
  | { type: "image"; field: string; frameField?: string; box: Box; parent?: "card"; radius?: "none" | "s" | "m" | "l" | "xl"; abs?: boolean; /** Верх картинки плавно уходит в фон: доля высоты (0..1) */ fadeTop?: number; /** Низ картинки плавно уходит в фон: доля высоты (0..1) */ fadeBottom?: number; /** false: в сторис не растягивать картинку на всю безопасную зону под заголовком */ storyFill?: boolean }
  /** Плоская плашка или линия: панель под иллюстрацией, подчёркивание, разделитель */
  | { type: "rect"; box: Box; parent?: "card"; abs?: boolean; /** Ключ палитры или HEX */ color: string; alpha?: number; radius?: "none" | "s" | "m" | "l" | "xl" }
  | { type: "stack"; box: Box; /** Рамка, когда логотип выключен: заголовок поднимается на его место */ noLogoBox?: Box; /** Как блок уступает место логотипу в углу: top (сверху) или bottom (снизу) */ logoAvoid?: "top" | "bottom"; parent?: "card"; valign: "top" | "middle" | "bottom"; gap: number; align?: Align; items: TextItem[] }
  | { type: "badge"; field: string; box: Box; parent?: "card"; size: number; align?: "left" | "center" }
  | { type: "logo"; item: string; box: Box; parent?: "card"; align?: "left" | "right" | "center" };

export interface Layout {
  /** Внутренний отступ карточки для элементов с parent: card, в долях ширины формата */
  pad?: number;
  elements: Element[];
}

export interface Template {
  id: string;
  title: string;
  description: string;
  brand: "gp" | "conf";
  order?: number;
  /** false: шаблон скрыт из студии (маркетолог его не видит) */
  enabled?: boolean;
  /** В архиве: скрыт из студии и из основного списка шаблонов */
  archived?: boolean;
  fields: FieldDef[];
  formats: string[];
  /** Выравнивание текста, которое можно выбирать */
  alignOptions?: Align[];
  defaultAlign?: Align;
  /** Шаблон можно зеркалить: объект справа, текст слева (для широких форматов и шапки письма) */
  mirrorable?: boolean;
  /** Показывать выбор акцентного цвета */
  accent?: boolean;
  /** Плоский фон одного из трёх цветов (data.bgColor, по умолчанию чёрный) вместо эффектов и стекла */
  solidBg?: boolean;
  profileLogo?: boolean;
  /** true: абстракции общего набора в этом шаблоне не показываются */
  noDecor?: boolean;
  /** Варианты композиции: свои раскладки на тот же набор полей. Первый совпадает с layouts */
  compositions?: { id: string; title: string; layouts: Partial<Record<LayoutClass | string, Layout>> }[];
  visual: { background: { category: string; tags?: string[] }; prompt?: string };
  /** Раскладка по классу формата, а для точной подгонки по id формата */
  layouts: Partial<Record<LayoutClass | string, Layout>>;
  motion?: string[];
}

/** Ссылка на ассет с ручной подгонкой. dx и dy в долях размера рамки (-0.5..0.5). */
export interface AssetRef {
  byFormat?: Record<string, Omit<AssetRef, "assetId" | "byFormat">>;
  assetId: string | null;
  scale: number;
  dx: number;
  dy: number;
  /** Объект вне рамки раскладки: в слот 3x3 или в свободной точке (как доп. картинка) */
  place?: { mode: "slot" | "free"; slot?: DecorSlot; x?: number; y?: number; size: number };
  rotate?: number;
  opacity?: number;
  logoMask?: LogoMask;
  flip?: boolean;
  /** place-режим: поверх текста и карточек (по умолчанию под ними, как картинки фона) */
  front?: boolean;
  /** Перекраска одноцветного ассета (категория abstract) */
  color?: DecorColor;
}

export type TextValue = { ru: string; en: string };
export type ListValue = { ru: string[]; en: string[] };

/** Выравнивание текста в блоке */
export type Align = "left" | "center" | "right";

export type BackgroundCrop = { bgScale: number; bgDx: number; bgDy: number };

export function backgroundCrop(data: PostData, formatId?: string): BackgroundCrop {
  const crop = formatId ? data.profileBackgrounds?.[formatId] : undefined;
  return crop ?? { bgScale: data.bgScale ?? 1, bgDx: data.bgDx ?? 0, bgDy: data.bgDy ?? 0 };
}

export interface PostData {
  fields: Record<string, TextValue | ListValue | AssetRef | string | undefined>;
  backgroundAssetId: string | null;
  autoBackground?: boolean;
  /** Масштаб картинки-фона: 1 (по умолчанию) до 3. Меньше 1 нельзя, иначе откроются края */
  bgScale?: number;
  /** Сдвиг увеличенного фона от -1 (левый/верхний край) до 1 (правый/нижний), 0 по центру */
  bgDx?: number;
  bgDy?: number;
  /** Базовый текст поверх картинки-фона инвертируется в местах, где сливается с ней (по умолчанию включено) */
  autoContrast?: boolean;
  verticalFit?: boolean;
  /** Кегль заголовка на одну ступень типошкалы меньше или больше стандартного */
  titleStep?: -1 | 1;
  bottomFrame?: boolean;
  dateLayout?: "auto" | "compact" | "template";
  dates?: import("./dates").DateLayout;
  profileBackgrounds?: Record<string, BackgroundCrop>;
  /** Ключ акцентного цвета: primary или ключ продукта */
  accent: string;
  highlightStyles?: Record<string, "color" | "marker">;
  align: Align | null;
  /** Выбранная композиция (id из template.compositions), по умолчанию первая */
  composition?: string;
  /** Пост помечен как удачный пример: показывается в студии вверху вместо списка черновиков */
  example?: boolean;
  /** Угол логотипа (по умолчанию слева сверху). Только для шаблонов с плоским фоном */
  logoPos?: LogoPos;
  /** Без угла плашки привязаны к заголовку. */
  badgeCorner?: LogoPos;
  badgeLayout?: "column" | "row";
  badgePosition?: "below" | "above";
  /** Режим логотипа: inline (по умолчанию) вписан в рамку текстового блока, hang размещает знаки под текстом */
  logoMode?: LogoMode;
  /** Абстракции общего набора: false выключает все, по умолчанию включены */
  decorOn?: boolean;
  /** Правки отдельных абстракций набора в этом посте */
  decor?: Record<string, DecorOverride>;
  /** Дополнительные картинки этого поста */
  extras?: ExtraImage[];
  /** Цвет плоского фона для шаблонов с solidBg: по умолчанию dark (чёрный) */
  bgColor?: BgColor;
  /** Фон без картинки: null или не задан — из brand.effects.background */
  bgStyle?: "glow" | "blobs" | "none" | null;
  /** Материал карточки: null или не задан — как в шаблоне */
  glass?: "frosted" | "fluted" | null;
  /** Стеклянный фрейм включён (по умолчанию да) */
  /** Анимация: выбранные пресеты, длительность, петля */
  motion?: PostMotion | null;
  glassOn?: boolean;
  /** Вид стеклянной рамки: плита (по умолчанию) или классическое тонкое стекло */
  glassStyle?: "slab" | "classic" | null;
  /** Тон стекла: прозрачное, тёмное, светлое (по умолчанию прозрачное) */
  glassTone?: "clear" | "dark" | "light" | null;
  /** Логотип показан (по умолчанию да) */
  logoOn?: boolean;
  profileScales?: Record<string, number>;
  /** Логотип партнёра или площадки (ассет): рисуется рядом с логотипом GamePush через разделитель */
  partnerLogo?: string | null;
  partnerLogos?: string[];
  /** Зеркальная раскладка: объект справа, текст слева (по умолчанию). false: объект слева. Только для шаблонов с mirrorable и широких форматов */
  mirror?: boolean;
  /** Зерно включено (по умолчанию да) */
  grainOn?: boolean;
  /** Цвет текста по полям: ключ палитры (text, textMuted, accent, primary, white, black) или HEX */
  colors?: Record<string, string>;
}

export type BgColor = "dark" | "light" | "green";

/** Угол безопасной зоны, в котором стоит логотип GamePush */
export type LogoPos = "tl" | "tr" | "bl" | "br";
export function partnerIds(data: PostData): string[] {
  return [...new Set(data.partnerLogos ?? (data.partnerLogo ? [data.partnerLogo] : []))];
}
export type LogoMode = "inline" | "hang";
export const LOGO_MODES: { id: LogoMode; title: string }[] = [
  { id: "inline", title: "Вписанное" },
  { id: "hang", title: "В плашке" },
];
/** Угол логотипа: выбранный, иначе справа сверху для inline и слева сверху для hang */
export const logoCornerOf = (data: { logoPos?: LogoPos; logoMode?: LogoMode }): LogoPos => data.logoPos ?? ((data.logoMode ?? "inline") === "inline" ? "tr" : "tl");
export const LOGO_POSITIONS: { id: LogoPos; title: string }[] = [
  { id: "tl", title: "Сверху слева" },
  { id: "tr", title: "Сверху справа" },
  { id: "bl", title: "Снизу слева" },
  { id: "br", title: "Снизу справа" },
];

export const DECOR_SLOTS = [
  "tl", "t25", "tc", "t75", "tr",
  "u25l", "u25x25", "u25c", "u25x75", "u25r",
  "ml", "m25", "c", "m75", "mr",
  "d75l", "d75x25", "d75c", "d75x75", "d75r",
  "bl", "b25", "bc", "b75", "br",
] as const;
export type DecorSlot = typeof DECOR_SLOTS[number];
export const BASIC_SLOTS: DecorSlot[] = ["tl", "tc", "tr", "ml", "c", "mr", "bl", "bc", "br"];
export const DECOR_AXIS = [0, 0.25, 0.5, 0.75, 1] as const;
/** Крайние направляющие совпадают с обрезом. Вытянутые форматы сгруппированы вокруг иллюстрации. */
export function decorGridFor(w: number, h: number) {
  const ratio = w / h;
  if (ratio < 0.7) return { x: DECOR_AXIS, y: [0, 0.32, 0.5, 0.76, 1] };
  if (ratio < 0.95) return { x: DECOR_AXIS, y: [0, 0.28, 0.5, 0.76, 1] };
  if (ratio > 1.2) return { x: [0, 0.22, 0.5, 0.78, 1], y: [0, 0.27, 0.5, 0.77, 1] };
  return { x: DECOR_AXIS, y: DECOR_AXIS };
}
export function slotPoint(slot: DecorSlot, grid = decorGridFor(1, 1)) {
  const idx = DECOR_SLOTS.indexOf(slot);
  const i = idx < 0 ? 12 : idx;
  return { x: grid.x[i % 5], y: grid.y[Math.floor(i / 5)] };
}
export const DECOR_SLOT_TITLES = Object.fromEntries(DECOR_SLOTS.map((s, i) => [
  s, s === "c" ? "Центр" : ["Верх", "Выше центра", "Середина", "Ниже центра", "Низ"][Math.floor(i / 5)]
    + " · " + ["слева", "левее центра", "по центру", "правее центра", "справа"][i % 5],
])) as Record<DecorSlot, string>;

/** Перекраска одноцветной абстракции при отрисовке. Без цвета рисуется как есть. */
export type DecorColor = "green" | "white" | "dark";

/** Абстрактный элемент общего набора бренда (brand/decor.json): одинаково размещается во всех постах */
export interface DecorItem {
  id: string;
  title?: string;
  assetId: string;
  slot: DecorSlot;
  color?: DecorColor;
  /** Длинная сторона абстракции в долях короткой стороны холста. */
  size: number;
  opacity?: number;
  layer?: "back" | "front";
  flip?: boolean;
  rotate?: number;
  /** Устаревший параметр старых наборов, не влияет на сетку абстракций. */
  bleed?: number;
  enabled?: boolean;
}

/** Правка абстракции в одном посте */
export interface DecorOverride {
  on?: boolean;
  slot?: DecorSlot;
  size?: number;
  color?: DecorColor;
}

/** Дополнительная картинка поста: модель, абстракция, фото. Встаёт в слот или свободно (x, y) */
export interface ExtraImage {
  byFormat?: Record<string, Omit<ExtraImage, "id" | "assetId" | "byFormat">>;
  id: string;
  assetId: string;
  /** Слот: автоматическое место. Без слота картинка стоит по центру x, y */
  slot?: DecorSlot;
  /** Центр в долях холста (если нет слота) */
  x: number;
  y: number;
  /** Для абстракции в слоте — доля короткой стороны, иначе доля ширины холста. */
  size: number;
  rotate?: number;
  flip?: boolean;
  opacity?: number;
  /** Перекраска (для ассетов категории abstract) */
  color?: DecorColor;
  /** Поверх текста (по умолчанию под текстом) */
  front?: boolean;
}

export type Severity = "warn" | "error";

export interface Issue {
  code:
    | "overflow"
    | "smallFont"
    | "lowContrast"
    | "hangingPreposition"
    | "tooLong"
    | "noEnglish"
    | "required"
    | "maxChars"
    | "assetMissing";
  severity: Severity;
  message: string;
  field?: string;
}

/** Минимальный набор возможностей холста, общий для браузера и Node. */
export interface RenderEnv {
  layerStart?(kind: string): void;
  photoMask?(canvas: any, mask: any, crop: {sx:number; sy:number; sw:number; sh:number}): void;
  createCanvas(width: number, height: number): any;
}

export type ImageLike = any;

export interface AssetInfo {
  category?: string;
  id: string;
  name: string;
  status: string;
}

export interface RenderInput {
  brand: BrandTokens;
  template: Template;
  format: FormatItem;
  lang: Lang;
  data: PostData;
  /** Загруженные картинки по id ассета */
  images: Record<string, ImageLike | undefined>;
  /** Загруженные логотипы по id версии из logos.json */
  logos: Record<string, ImageLike | undefined>;
  assets: Record<string, AssetInfo | undefined>;
  /** Общий набор абстракций бренда (brand/decor.json) */
  decor?: DecorItem[];
  /** Масштаб пикселей относительно размера формата */
  scale?: number;
  /** Положение анимированного фона-пятен, 0..1 (для кадров анимации) */
  phase?: number;
  /** Момент анимации в секундах. Без него пост рисуется статично (итоговый вид) */
  time?: number;
  /** Параметры пресетов движения (по умолчанию DEFAULT_MOTION) */
  motionConfig?: MotionConfig;
  /** Рисовать пунктирные рамки на пустых местах под картинки (только для превью) */
  placeholders?: boolean;
}

export interface RenderResult {
  issues: Issue[];
}

export function layoutClassOf(format: FormatItem & { layoutClass?: string }): LayoutClass {
  const c = format.layoutClass as LayoutClass | undefined;
  if (c) return c;
  const w = format.width ?? 1;
  const h = format.height ?? 1;
  const r = w / h;
  if (r > 2.2) return "banner";
  if (r > 1.3) return "wide";
  if (r < 0.7) return "tall";
  return "square";
}
