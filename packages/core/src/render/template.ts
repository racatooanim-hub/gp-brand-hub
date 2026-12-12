/**
 * Шаблоны и форматы как данные: проверка перед сохранением, тестовый текст для превью
 * и геометрия слоёв раскладки (для редактора шаблонов).
 */
import type { FormatItem } from "../library";
import { defaultPostData } from "./post";
import { layoutClassOf, type Box, type Element, type FieldDef, type Layout, type LayoutClass, type ListValue, type PostData, type Template, type TextValue } from "./types";

export const LAYOUT_CLASSES: { id: LayoutClass; title: string }[] = [
  { id: "square", title: "Квадрат и портрет" },
  { id: "tall", title: "Высокий (сторис)" },
  { id: "wide", title: "Широкий" },
  { id: "banner", title: "Баннер (шапка письма)" },
];

export const FIELD_TYPES: { id: FieldDef["type"]; title: string }[] = [
  { id: "text", title: "Строка" },
  { id: "textarea", title: "Абзац" },
  { id: "list", title: "Список" },
  { id: "select", title: "Выбор из вариантов" },
  { id: "asset", title: "Картинка из библиотеки" },
  { id: "photo", title: "Фото в круге" },
];

export const ELEMENT_TYPES: { id: Element["type"]; title: string }[] = [
  { id: "card", title: "Стеклянная карточка" },
  { id: "stack", title: "Текстовый блок" },
  { id: "object", title: "Объект (3D, логотип)" },
  { id: "image", title: "Картинка в рамке" },
  { id: "rect", title: "Плашка или линия" },
  { id: "photo", title: "Фото в круге" },
  { id: "badge", title: "Бейдж" },
  { id: "logo", title: "Логотип" },
];

/** id шаблона: латиница, цифры и дефис. «formats» занят вкладкой редактора форматов */
export const TEMPLATE_ID_RE = /^[a-z][a-z0-9-]{1,39}$/;
const RESERVED_IDS = new Set(["formats", "new", "all"]);

// ── Тестовый текст ────────────────────────────────────────────────────────────
const LONG_WORDS = "Интеграция облачных сохранений для разработчиков веб-игр на любой площадке".split(" ");

/** Текст ровно на len символов из настоящих слов: так проверяем, что шаблон держит лимит поля. */
export function longText(len: number): string {
  let s = "";
  while (s.length < len) s += (s ? " " : "") + LONG_WORDS[s.split(" ").length % LONG_WORDS.length];
  return s.slice(0, len).trim();
}

/** Пост с самыми длинными текстами, которые разрешает шаблон. */
export function longPostData(t: Template, base: PostData = defaultPostData(t)): PostData {
  const d: PostData = JSON.parse(JSON.stringify(base));
  for (const f of t.fields) {
    if (f.type === "text" || f.type === "textarea") {
      const v = d.fields[f.id] as TextValue;
      // Поле-цифра: длинный текст в нём бессмыслен, берём крупное число
      if (f.id === "value") v.ru = v.en = "1000000+";
      else v.ru = v.en = longText(f.maxChars ?? 40);
    }
    if (f.type === "list") {
      const v = d.fields[f.id] as ListValue;
      const items = Array.from({ length: f.maxItems ?? 6 }, () => longText(f.maxChars ?? 70));
      v.ru = [...items];
      v.en = [...items];
    }
  }
  return d;
}

// ── Раскладка и геометрия ─────────────────────────────────────────────────────
export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Какая раскладка шаблона рисует формат: своя по id формата или общая по классу. */
export function layoutKeyFor(t: Template, format: FormatItem): string | null {
  if (t.layouts[format.id]) return format.id;
  const cls = layoutClassOf(format);
  return t.layouts[cls] ? cls : null;
}

export function safeRect(format: FormatItem): PxRect {
  const W = format.width ?? 1080;
  const H = format.height ?? 1080;
  const s = format.safe ?? { top: H * 0.05, right: W * 0.05, bottom: H * 0.05, left: W * 0.05 };
  return { x: s.left, y: s.top, w: W - s.left - s.right, h: H - s.top - s.bottom };
}

const placeBox = (box: Box, base: PxRect): PxRect => ({ x: base.x + box.x * base.w, y: base.y + box.y * base.h, w: box.w * base.w, h: box.h * base.h });

export interface ElementGeometry {
  /** Прямоугольник элемента в пикселях формата (для карточки «по тексту» это максимум) */
  rect: PxRect;
  /** Относительно чего задан box: безопасная зона или внутренняя часть карточки */
  base: PxRect;
  parent: "safe" | "card";
}

/** Геометрия слоёв так же, как её считает движок (без зеркала и без подгонки карточки под текст). */
export function layoutGeometry(layout: Layout, format: FormatItem): ElementGeometry[] {
  const W = format.width ?? 1080;
  const safe = safeRect(format);
  const pad = (layout.pad ?? 0.045) * W;
  let card: PxRect | null = null;
  return layout.elements.map((el) => {
    const inCard = "parent" in el && el.parent === "card" && card;
    const abs = "abs" in el && el.abs;
    const base = abs ? { x: 0, y: 0, w: W, h: format.height ?? 1080 } : inCard ? { x: card!.x + pad, y: card!.y + pad, w: Math.max(0, card!.w - pad * 2), h: Math.max(0, card!.h - pad * 2) } : safe;
    const rect = placeBox(el.box, base);
    if (el.type === "card") card = rect;
    return { rect, base, parent: inCard ? "card" : "safe" };
  });
}

/** Короткое имя слоя для списка в редакторе. */
export function elementLabel(el: Element, fields: FieldDef[]): string {
  const title = ELEMENT_TYPES.find((e) => e.id === el.type)?.title ?? el.type;
  const fieldName = (id: string) => fields.find((f) => f.id === id)?.label ?? id;
  switch (el.type) {
    case "stack":
      return `${title}: ${el.items.map((i) => fieldName(i.field)).join(", ") || "пусто"}`;
    case "object":
    case "image":
    case "photo":
    case "badge":
      return `${title}: ${fieldName(el.field)}`;
    case "logo":
      return `${title}: ${el.item}`;
    default:
      return title;
  }
}

// ── Проверка шаблона ──────────────────────────────────────────────────────────
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function checkBox(box: unknown, where: string, out: string[]) {
  const b = box as Box | undefined;
  if (!b || ![b.x, b.y, b.w, b.h].every(isNum)) {
    out.push(`${where}: рамка должна задаваться числами x, y, w, h`);
    return;
  }
  if (b.w <= 0 || b.h <= 0) out.push(`${where}: ширина и высота рамки должны быть больше нуля`);
  if (b.x < -0.5 || b.y < -0.5 || b.x + b.w > 1.5 || b.y + b.h > 1.5) out.push(`${where}: рамка далеко за пределами раскладки`);
}

/** Проблемы шаблона, из-за которых его нельзя сохранить. Пустой список: всё в порядке. */
export function validateTemplate(input: unknown, formats: FormatItem[]): string[] {
  const out: string[] = [];
  const t = input as Template;
  if (!t || typeof t !== "object") return ["Шаблон должен быть объектом"];
  if (typeof t.id !== "string" || !TEMPLATE_ID_RE.test(t.id)) out.push("id: латиница в нижнем регистре, цифры и дефис, от 2 до 40 символов, начинается с буквы");
  else if (RESERVED_IDS.has(t.id)) out.push(`id «${t.id}» занят, выберите другой`);
  if (typeof t.title !== "string" || !t.title.trim()) out.push("Нет названия шаблона");
  if (t.brand !== "gp" && t.brand !== "conf") out.push("brand: gp или conf");
  if (!Array.isArray(t.fields)) return [...out, "fields должен быть списком"];
  if (!Array.isArray(t.formats) || t.formats.length === 0) out.push("Выберите хотя бы один формат");
  if (!t.layouts || typeof t.layouts !== "object") return [...out, "Нет раскладок (layouts)"];

  const ids = new Set<string>();
  for (const f of t.fields) {
    const name = f?.label || f?.id || "?";
    if (!f || typeof f.id !== "string" || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(f.id)) out.push(`Поле «${name}»: id латиницей, без пробелов`);
    else if (ids.has(f.id)) out.push(`Поле «${f.id}» встречается дважды`);
    else ids.add(f.id);
    if (!f?.label) out.push(`Поле «${f?.id}»: нет подписи`);
    if (!FIELD_TYPES.some((x) => x.id === f?.type)) out.push(`Поле «${name}»: неизвестный тип «${f?.type}»`);
    if (f?.maxChars !== undefined && (!isNum(f.maxChars) || f.maxChars < 1)) out.push(`Поле «${name}»: лимит символов должен быть положительным числом`);
    if (f?.type === "list" && f.maxItems !== undefined && (!isNum(f.maxItems) || f.maxItems < 1)) out.push(`Поле «${name}»: число пунктов должно быть положительным`);
    if (f?.type === "select" && (!Array.isArray(f.options) || f.options.length === 0)) out.push(`Поле «${name}»: у выбора должен быть хотя бы один вариант`);
    if ((f?.type === "asset" || f?.type === "photo") && !f.category) out.push(`Поле «${name}»: укажите категорию библиотеки`);
  }

  for (const fid of t.formats ?? []) {
    const format = formats.find((f) => f.id === fid);
    if (!format) {
      out.push(`Формат «${fid}» не найден в справочнике форматов`);
      continue;
    }
    if (!layoutKeyFor(t, format)) out.push(`Для формата «${format.title}» нет раскладки (нужна «${layoutClassOf(format)}» или «${format.id}»)`);
  }

  const sets: [string, Template["layouts"]][] = [["", t.layouts], ...(t.compositions ?? []).map((c): [string, Template["layouts"]] => [`${c.title}: `, c.layouts ?? {}])];
  for (const [prefix, layoutsOfSet] of sets)
  for (const [key0, layout] of Object.entries(layoutsOfSet)) {
    const key = prefix + key0;
    if (!layout || !Array.isArray(layout.elements)) {
      out.push(`Раскладка «${key}»: нет списка элементов`);
      continue;
    }
    if (layout.pad !== undefined && (!isNum(layout.pad) || layout.pad < 0 || layout.pad > 0.2)) out.push(`Раскладка «${key}»: отступ карточки от 0 до 0.2`);
    let hasCard = false;
    layout.elements.forEach((el, i) => {
      const where = `Раскладка «${key}», слой ${i + 1}`;
      if (!el || !ELEMENT_TYPES.some((x) => x.id === el.type)) {
        out.push(`${where}: неизвестный тип «${(el as { type?: string })?.type}»`);
        return;
      }
      checkBox(el.box, where, out);
      if ("parent" in el && el.parent === "card" && !hasCard) out.push(`${where}: лежит в карточке, но карточки выше нет`);
      if (el.type === "card") hasCard = true;
      if ("field" in el && !ids.has(el.field)) out.push(`${where}: нет поля «${el.field}»`);
      if (el.type === "stack") {
        if (!Array.isArray(el.items)) out.push(`${where}: нет строк текста`);
        else
          el.items.forEach((it, j) => {
            if (!ids.has(it.field)) out.push(`${where}, строка ${j + 1}: нет поля «${it.field}»`);
            if (!it.size || !isNum(it.size.max) || !isNum(it.size.min) || it.size.min <= 0 || it.size.min > it.size.max)
              out.push(`${where}, строка ${j + 1}: размер шрифта: минимум больше нуля и не больше максимума`);
          });
      }
      if (el.type === "badge" && !isNum(el.size)) out.push(`${where}: у бейджа нет размера`);
    });
  }
  return out;
}

// ── Проверка форматов ─────────────────────────────────────────────────────────
export const FORMAT_ID_RE = /^[a-z][a-z0-9-]{1,29}$/;

/** Проблемы справочника форматов. templates нужны, чтобы не дать удалить формат, которым пользуются. */
export function validateFormats(input: unknown, templates: Template[] = []): string[] {
  const out: string[] = [];
  const items = (input as { items?: FormatItem[] })?.items;
  if (!Array.isArray(items)) return ["В formats.json должен быть список items"];
  const ids = new Set<string>();
  for (const f of items) {
    const name = f?.title || f?.id || "?";
    if (!f || typeof f.id !== "string" || !FORMAT_ID_RE.test(f.id)) out.push(`Формат «${name}»: id латиницей в нижнем регистре, цифры и дефис`);
    else if (ids.has(f.id)) out.push(`Формат «${f.id}» встречается дважды`);
    else ids.add(f.id);
    if (!f?.title) out.push(`Формат «${f?.id}»: нет названия`);
    const sized = f?.width != null || f?.height != null;
    if (sized && (!isNum(f.width) || !isNum(f.height) || f.width < 16 || f.height < 16 || f.width > 8000 || f.height > 8000))
      out.push(`Формат «${name}»: ширина и высота от 16 до 8000 px`);
    if (!sized && !f?.verify) out.push(`Формат «${name}»: без размера он должен быть помечен «уточнить»`);
    if (f?.safe) {
      const s = f.safe;
      if (![s.top, s.right, s.bottom, s.left].every((v) => isNum(v) && v >= 0)) out.push(`Формат «${name}»: отступы безопасной зоны должны быть числами от нуля`);
      else if (isNum(f.width) && isNum(f.height) && (s.left + s.right >= f.width * 0.9 || s.top + s.bottom >= f.height * 0.9))
        out.push(`Формат «${name}»: безопасная зона почти не оставляет места`);
    }
    if (f?.minFont != null && (!isNum(f.minFont) || f.minFont <= 0)) out.push(`Формат «${name}»: минимальный кегль должен быть положительным`);
    if (f?.video && (!isNum(f.video.minSec) || !isNum(f.video.maxSec) || f.video.minSec <= 0 || f.video.minSec > f.video.maxSec))
      out.push(`Формат «${name}»: длительность видео: от больше нуля, до не меньше от`);
    if (f?.exportScale !== undefined && (!isNum(f.exportScale) || f.exportScale < 1 || f.exportScale > 4)) out.push(`Формат «${name}»: множитель экспорта от 1 до 4`);
    if (f?.layoutClass !== undefined && !LAYOUT_CLASSES.some((c) => c.id === f.layoutClass)) out.push(`Формат «${name}»: неизвестный класс раскладки «${f.layoutClass}»`);
  }
  for (const t of templates) {
    for (const fid of t.formats ?? []) if (!ids.has(fid)) out.push(`Формат «${fid}» нужен шаблону «${t.title}». Сначала уберите его из шаблона`);
  }
  return out;
}

/** Новый id на основе старого: feature → feature-2, feature-3… */
export function nextFreeId(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  const stem = base.replace(/-\d+$/, "").slice(0, 36);
  for (let n = 2; n < 1000; n++) {
    const id = `${stem}-${n}`;
    if (!set.has(id)) return id;
  }
  return `${stem}-${Date.now().toString(36)}`;
}

export type { Layout };
