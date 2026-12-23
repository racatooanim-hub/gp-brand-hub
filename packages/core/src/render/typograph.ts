import type { Lang } from "./types";

const NBSP = " ";

/** Короткие слова, после которых не должно быть переноса строки. */
const RU_SHORT = new Set(
  (
    "а без в во вы да для до е если за и из или к ко как ли на над не ни но о об от по под при про с со та то у уж " +
    "я я он мы ты же бы"
  ).split(" "),
);
const EN_SHORT = new Set("a an the of to in on at by or and is as it if so we".split(" "));

export const HANGING_RU = RU_SHORT;

/**
 * Типографика: «ёлочки», длинное тире, неразрывные пробелы после предлогов и союзов,
 * многоточие. Не меняет смысл текста и безопасна для повторного применения.
 */
export function typograph(input: string, lang: Lang = "ru"): string {
  let s = input.replace(/\r/g, "");
  s = s.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();

  // Многоточие и тире
  s = s.replace(/\.{3}/g, "…");
  s = s.replace(/(^|\s)--?(\s|$)/g, `$1—$2`).replace(/(\S) — (\S)/g, `$1${NBSP}— $2`);
  s = s.replace(/(\d)[^\S\n]*[-–][^\S\n]*(\d)/g, "$1–$2");

  // Кавычки
  if (lang === "ru") s = quotes(s, "«", "»", "„", "“");
  else s = quotes(s, "“", "”", "‘", "’");

  // Неразрывный пробел после коротких слов
  const set = lang === "ru" ? RU_SHORT : EN_SHORT;
  s = s.replace(/(?<=^|[\s(«“"*])([A-Za-zА-Яа-яЁё]{1,3}) (?=\S)/g, (m, word: string) =>
    set.has(word.toLowerCase()) ? `${word}${NBSP}` : m,
  );
  // Число и единица: «5 лет», «12 сентября»
  s = s.replace(/(\d) (?=[A-Za-zА-Яа-яЁё%])/g, `$1${NBSP}`);
  return s;
}

function quotes(s: string, open: string, close: string, openIn: string, closeIn: string): string {
  let depth = 0;
  return s.replace(/["«»“”„]/g, (q, offset: number) => {
    const prev = offset === 0 ? " " : s[offset - 1];
    const opens = /[\s(\[{ —–*-]/.test(prev) || offset === 0;
    if (opens && q !== "»" && q !== "”") {
      depth++;
      return depth === 1 ? open : openIn;
    }
    const out = depth > 1 ? closeIn : close;
    depth = Math.max(0, depth - 1);
    return out;
  });
}

/** Слово в конце строки, после которого нельзя заканчивать строку. */
export function isHangingWord(word: string, lang: Lang): boolean {
  const w = word.replace(/[^A-Za-zА-Яа-яЁё]/g, "").toLowerCase();
  if (!w || w.length > 3) return false;
  return (lang === "ru" ? RU_SHORT : EN_SHORT).has(w);
}

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

/** Имя для файла: латиница, цифры и дефисы. */
export function slugify(input: string, max = 40): string {
  const out = input
    .toLowerCase()
    .split("")
    .map((c) => TRANSLIT[c] ?? c)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
  return out || "post";
}
