import type { FieldDef, Lang, PostData, TextValue } from "./types";

export const supportsDates = (id?: string) => id === "promo-offer" || id === "service-notice";

// Перенесённые макеты сохраняют исходные значения, подписи и настройки цветов.
export function noticeFields(fields: FieldDef[], data: PostData): FieldDef[] {
  if (!data.fields.value && !data.dates) return fields;
  return fields.flatMap((f): FieldDef[] => f.id !== "date" ? [f] : [
    {id:"value", type:"text", label:"Число или период", required:true, maxChars:20, translatable:false},
    {id:"unit", type:"text", label:"Подпись", maxChars:40},
  ]);
}

export type PostDate = { day: string; month: number };
export type DateLayout = { mode: "range" | "list"; items: PostDate[]; wideRight?: boolean };
export const monthNames = {
  ru: "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split(" "),
  en: "January February March April May June July August September October November December".split(" "),
};
export function validDate({day, month}: PostDate) {
  return /^\d{1,2}$/.test(day) && +day > 0 && +day <= [31,29,31,30,31,30,31,31,30,31,30,31][month-1];
}

export function initialDates(data: PostData): DateLayout {
  const text = (data.fields.date as TextValue | undefined)?.ru?.trim();
  if (!data.fields.value && text) {
    const found = Array.from(text.toLowerCase().matchAll(/(?:^|[^0-9])([0-9]{1,2})\s+([а-яё]+)/g));
    const named = found.map(m => ({day:m[1],month:monthNames.ru.indexOf(m[2])+1})).filter(validDate);
    if (named.length) return {mode:named.length === 2 ? "range" : "list",items:named.slice(0,4)};
  }
  const value = ((data.fields.value ?? data.fields.date) as TextValue)?.ru?.replace(/\*/g, "").trim() ?? "";
  const unit = data.fields.unit as TextValue | undefined;
  const month = monthNames.ru.indexOf(unit?.ru?.trim().toLowerCase() ?? "") + 1;
  const parts = value.split(/[\s–—,-]+/);
  const items: PostDate[] = [];
  for (const part of parts.slice(0,4)) {
    const match = /^(\d{1,2})(?:[./](\d{1,2}))?$/.exec(part);
    if (!match || +match[1] < 1 || +match[1] > 31) continue;
    const prev = items[items.length-1];
    const m = prev ? (+match[1] < +prev.day ? prev.month % 12 + 1 : prev.month) : month || new Date().getMonth()+1;
    items.push({day:match[1], month:match[2] && +match[2] >= 1 && +match[2] <= 12 ? +match[2] : m});
  }
  if (!items.length) return {mode:"range", items:[{day:"31", month:12},{day:"10",month:1}]};
  return {mode:items.length === 2 ? "range" : "list", items};
}

export function dateWidth(dates: DateLayout) {
  const count = dates.items.length;
  return count * 1.21 + (count - 1) * (count === 2 && dates.mode === "range" ? 0.71 : 0.24);
}

export function drawDates(ctx: any, dates: DateLayout, lang: Lang, x: number, top: number, size: number, unitColor: string, family: string) {
  const range = dates.mode === "range" && dates.items.length === 2;
  const step = range ? 1.92 : 1.45;
  ctx.save();
  ctx.textAlign = "center";
  const digitFont = ctx.font;
  for (const [i, date] of dates.items.entries()) {
    const cx = x + (0.605 + i * step) * size;
    ctx.font = digitFont;
    ctx.fillText(date.day || "–", cx, top + size * 0.81);
    if (range && !i) {
      const dash = x + dateWidth(dates) * size / 2;
      ctx.fillRect(dash - size * 0.21, top + size * 0.415, size * 0.42, size * 0.064);
    }
  }
  ctx.fillStyle = unitColor;
  const months = dates.items.map(d => monthNames[lang][d.month - 1]);
  ctx.font = `500 ${size * 0.235}px "${family}"`;
  const max = Math.max(...months.map(m => ctx.measureText(m).width));
  if (max > size * 1.2) ctx.font = `500 ${size * 0.235 * (size * 1.2 / max)}px "${family}"`;
  months.forEach((m, i) => ctx.fillText(m, x + (0.605 + i * step) * size, top + size * 1.145));
  ctx.restore();
}
