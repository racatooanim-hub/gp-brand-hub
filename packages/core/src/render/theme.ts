import type { BrandTokens } from "../tokens";
import type { BgColor, DecorColor } from "./types";

export interface BgTheme {
  id: BgColor;
  title: string;
  bg: string;
  text: string;
  textMuted: string;
  /** Акцент по умолчанию (цвет крупной цифры, месяца, даты): primary значит основной цвет бренда, иначе HEX */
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
  dark: { id: "dark", title: "Чёрный", bg: "#161A14", text: "#FFFFFF", textMuted: "#A9B3A6", accent: "primary", surface: "#222920", surface2: "#2E372B", inverse: "#D5DFD3", onInverse: "#161A14", logo: "primary" },
  light: { id: "light", title: "Белый", bg: "#F5F6F1", text: "#161A14", textMuted: "#5C6659", accent: "primary", surface: "#E6EAE0", surface2: "#D5DBCF", inverse: "#161A14", onInverse: "#FFFFFF", logo: "onLight" },
  green: { id: "green", title: "Зелёный", bg: "#04BC04", text: "#0E130D", textMuted: "#16401A", accent: "#FFFFFF", surface: "#03A203", surface2: "#028A02", inverse: "#F5F7F1", onInverse: "#0E130D", logo: "onGreen" },
};

export const BG_COLORS: BgColor[] = ["dark", "light", "green"];

export const themeOf = (data: { bgColor?: BgColor }): BgTheme => BG_THEMES[data.bgColor ?? "dark"] ?? BG_THEMES.dark;

/** Цвета перекраски абстрактных элементов: мастер-зелёный логотипа, белый и тот же «чёрный», что у фона. */
export const DECOR_COLORS: Record<DecorColor, string> = { green: "#1FDB01", white: "#FFFFFF", dark: BG_THEMES.dark.bg };
export const DECOR_COLOR_TITLES: Record<DecorColor, string> = { green: "Зелёный", white: "Белый", dark: "Тёмный" };
export const DECOR_COLOR_IDS: DecorColor[] = ["green", "white", "dark"];

/** Цвет акцента темы: на чёрном и белом это основной зелёный бренда, на зелёном фоне белый. */
export const themeAccent = (brand: BrandTokens, theme: BgTheme): string => (theme.accent === "primary" ? brand.colors.primary : theme.accent);

/** Бренд с палитрой выбранного фона: тексты, фон и акцент меняются, остальное как есть. */
export function themedBrand(brand: BrandTokens, theme: BgTheme): BrandTokens {
  return { ...brand, colors: { ...brand.colors, bg: theme.bg, text: theme.text, textMuted: theme.textMuted, primary: themeAccent(brand, theme), surface: theme.surface, surface2: theme.surface2, inverse: theme.inverse, onInverse: theme.onInverse } };
}
