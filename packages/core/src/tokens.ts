import { contrastRatio, isHex, wcag, type WcagResult } from "./color";

export interface FontToken {
  family: string;
  weights: number[];
  /** Путь внутри brand/, например fonts/Onest-Variable.ttf */
  file?: string;
  variable?: boolean;
  /** Статичные начертания: по файлу на каждый вес (если шрифт не вариативный) */
  files?: { weight: number; file: string }[];
}

export interface GlassStroke {
  from: string;
  to: string;
  angle: number;
}

export interface BrandTokens {
  version: string;
  identity?: {
    draft?: boolean;
    mission: string;
    positioning: string;
    character: string[];
    audience: string[];
  };
  colors: {
    primary: string;
    primaryDark: string;
    bg: string;
    surface: string;
    surface2: string;
    text: string;
    textMuted: string;
    /** Плитка «наоборот» и текст на ней: задаются темой фона поста */
    inverse?: string;
    onInverse?: string;
    light: { bg: string; surface: string; text: string };
    product: Record<string, string>;
    status: Record<string, string>;
  };
  fonts: { display: FontToken; text: FontToken; mono: FontToken };
  type: { case: string; tracking: number; lineHeight: number; scale: number[] };
  radius: { s: number; m: number; l: number; xl: number; smoothing: number };
  grid?: { spacing: number[]; strokes: number[] };
  glass: {
    frosted: { fill: string; blur: number; stroke: GlassStroke; strokeWidth: number; noise: number; veil?: number };
    fluted: { ribWidth: number; ribAngle: number; distortion: number; blur: number; highlight: number };
    /** Тона стеклянного фрейма: прозрачный, тёмный, светлый */
    tones?: Partial<Record<"clear" | "dark" | "light", { tint?: string; desat?: number; sheen?: number; rim?: number }>>;
    /** Кромка: толщина яркой линии, сила свечения, ширина зоны преломления */
    rim?: { width?: number; strength?: number; refraction?: number };
  };
  effects: { grain: number; glowAllowed: boolean; glow?: { intensity: number; streaks: number }; /** Фон постов по умолчанию: лучи или пятна */ background?: "glow" | "blobs" | "none" };
  /** Оформление самого хаба (не постов): тёмный фон, стекло, живые пятна */
  ui?: {
    bg: string;
    glass: string;
    glassStrong: string;
    line: string;
    lime: string;
    /** Цвета размытых «пятен» фона, от 3 до 5 */
    blobs: string[];
  };
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());

/** CSS-переменные интерфейса. Единственное место, где токены превращаются в CSS. */
export function tokensToCssVars(t: BrandTokens): Record<string, string> {
  const v: Record<string, string> = {};
  const c = t.colors;
  v["--c-primary"] = c.primary;
  v["--c-primary-dark"] = c.primaryDark;
  v["--c-bg"] = c.bg;
  v["--c-surface"] = c.surface;
  v["--c-surface-2"] = c.surface2;
  v["--c-text"] = c.text;
  v["--c-text-muted"] = c.textMuted;
  v["--c-light-bg"] = c.light.bg;
  v["--c-light-surface"] = c.light.surface;
  v["--c-light-text"] = c.light.text;
  for (const [k, val] of Object.entries(c.product)) v[`--c-product-${kebab(k)}`] = val;
  for (const [k, val] of Object.entries(c.status)) v[`--c-${kebab(k)}`] = val;

  v["--font-display"] = `"${t.fonts.display.family}", system-ui, sans-serif`;
  v["--font-text"] = `"${t.fonts.text.family}", system-ui, sans-serif`;
  v["--font-mono"] = `"${t.fonts.mono.family}", ui-monospace, Menlo, Consolas, monospace`;
  v["--tracking"] = `${t.type.tracking}em`;
  v["--line-height"] = String(t.type.lineHeight);

  v["--r-s"] = `${t.radius.s}px`;
  v["--r-m"] = `${t.radius.m}px`;
  v["--r-l"] = `${t.radius.l}px`;
  v["--r-xl"] = `${t.radius.xl}px`;

  const f = t.glass.frosted;
  v["--glass-fill"] = f.fill;
  v["--glass-blur"] = `${f.blur}px`;
  v["--glass-stroke"] = `linear-gradient(${f.stroke.angle}deg, ${f.stroke.from}, ${f.stroke.to})`;
  v["--glass-stroke-width"] = `${f.strokeWidth}px`;
  v["--grain"] = String(t.effects.grain);
  if (t.ui) {
    v["--ui-bg"] = t.ui.bg;
    v["--ui-glass"] = t.ui.glass;
    v["--ui-glass-strong"] = t.ui.glassStrong;
    v["--ui-line"] = t.ui.line;
    v["--ui-lime"] = t.ui.lime;
    t.ui.blobs.forEach((c, i) => (v[`--ui-blob-${i + 1}`] = c));
  }
  return v;
}

/** @font-face для шрифтов бренда. baseUrl указывает на раздачу папки brand/. */
export function fontFaceCss(t: BrandTokens, baseUrl: string): string {
  const seen = new Set<string>();
  const rules: string[] = [];
  const fmtOf = (file: string) => {
    const ext = file.split(".").pop()?.toLowerCase();
    return ext === "woff2" ? "woff2" : ext === "woff" ? "woff" : ext === "otf" ? "opentype" : "truetype";
  };
  const face = (family: string, file: string, weight: string) =>
    `@font-face{font-family:"${family}";src:url("${baseUrl}/${file}") format("${fmtOf(file)}");font-weight:${weight};font-display:swap}`;
  for (const font of Object.values(t.fonts)) {
    if (font.files?.length) {
      for (const f of font.files) {
        const key = `${font.family}|${f.file}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rules.push(face(font.family, f.file, String(f.weight)));
      }
      continue;
    }
    if (!font.file) continue;
    const key = `${font.family}|${font.file}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rules.push(face(font.family, font.file, font.variable ? "100 900" : String(font.weights[0] ?? 400)));
  }
  return rules.join("\n");
}

export interface ContrastPair extends WcagResult {
  label: string;
  fg: string;
  bg: string;
}

/** Пары цветов, которые на практике стоят рядом, с проверкой контраста. */
export function contrastPairs(t: BrandTokens): ContrastPair[] {
  const c = t.colors;
  const defs: [string, string, string][] = [
    ["Текст на фоне", c.text, c.bg],
    ["Текст на карточке", c.text, c.surface],
    ["Приглушённый текст на фоне", c.textMuted, c.bg],
    ["Приглушённый текст на карточке", c.textMuted, c.surface],
    ["Акцент на фоне", c.primary, c.bg],
    ["Тёмный текст на акценте", c.bg, c.primary],
    ["Белый текст на акценте (кнопки сайта)", c.text, c.primary],
    ["Тёмный акцент на светлом", c.primaryDark, c.light.bg],
    ["Текст на светлом фоне", c.light.text, c.light.bg],
    ["Текст на светлой карточке", c.light.text, c.light.surface],
    ...Object.entries(c.product).map(([k, val]): [string, string, string] => [`Продукт «${k}» на фоне`, val, c.bg]),
    ["Ошибка на фоне", c.status.danger ?? "#FF5A4E", c.bg],
    ["Предупреждение на фоне", c.status.warning ?? "#F5B83D", c.bg],
  ];
  return defs
    .filter(([, fg, bg]) => isHex(fg) && isHex(bg))
    .map(([label, fg, bg]) => ({ label, fg, bg, ...wcag(contrastRatio(fg, bg)) }));
}
