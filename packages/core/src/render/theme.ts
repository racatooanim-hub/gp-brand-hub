import type { BrandTokens } from "../tokens";
import type { BgColor } from "./types";

export interface BgTheme {
  id: BgColor;
  title: string;
  bg: string;
  text: string;
  textMuted: string;
  /** Акцент по умолчанию (цвет крупной цифры, месяца, даты) */
  accent: string;
  surface: string;
  surface2: string;
  /** Плитка «наоборот»: светлая на тёмном и тёмная на светлом */
  inverse: string;
  onInverse: string;
  /** Версия логотипа GamePush из logos.json */
  logo: string;
}

export const BG_THEMES: Record<BgColor, BgTheme> = {
  dark: { id: "dark", title: "Чёрный", bg: "#161A14", text: "#FFFFFF", textMuted: "#A9B3A6", accent: "#80F27E", surface: "#222920", surface2: "#2E372B", inverse: "#D5DFD3", onInverse: "#161A14", logo: "primary" },
  light: { id: "light", title: "Белый", bg: "#F5F6F1", text: "#161A14", textMuted: "#5C6659", accent: "#067F06", surface: "#E6EAE0", surface2: "#D5DBCF", inverse: "#161A14", onInverse: "#FFFFFF", logo: "onLight" },
  green: { id: "green", title: "Зелёный", bg: "#04BC04", text: "#0E130D", textMuted: "#16401A", accent: "#0A3D0A", surface: "#03A203", surface2: "#028A02", inverse: "#F5F7F1", onInverse: "#0E130D", logo: "onGreen" },
};

export const BG_COLORS: BgColor[] = ["dark", "light", "green"];

export const themeOf = (data: { bgColor?: BgColor }): BgTheme => BG_THEMES[data.bgColor ?? "dark"] ?? BG_THEMES.dark;

/** Бренд с палитрой выбранного фона: тексты, фон и акцент меняются, остальное как есть. */
export function themedBrand(brand: BrandTokens, theme: BgTheme): BrandTokens {
  return { ...brand, colors: { ...brand.colors, bg: theme.bg, text: theme.text, textMuted: theme.textMuted, primary: theme.accent, surface: theme.surface, surface2: theme.surface2, inverse: theme.inverse, onInverse: theme.onInverse } };
}
