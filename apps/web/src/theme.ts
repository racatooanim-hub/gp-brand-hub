import { useLayoutEffect, useState } from "react";
import { fontFaceCss, tokensToCssVars, type BrandTokens } from "@gp/core";
import { FILES } from "./api";

const STORE_KEY = "gp.theme";
export type Theme = "dark" | "light";

/** Тема интерфейса: data-theme на <html>, выбор в localStorage, по умолчанию из системы. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(STORE_KEY, theme);
  }, [theme]);
  return [theme, setTheme];
}

/** Светлая палитра: фон и текст из colors.light, стекло — светлое, акцент общий. */
function lightVars(t: BrandTokens): Record<string, string> {
  const c = t.colors;
  return {
    "--c-bg": c.light.bg,
    "--c-surface": c.light.surface,
    "--c-surface-2": "#ECECEC",
    "--c-text": c.light.text,
    "--c-text-muted": "#6E6E6E",
    "--ui-bg": "#F2F5F2",
    "--ui-glass": "rgba(255,255,255,.6)",
    "--ui-glass-strong": "rgba(255,255,255,.85)",
    "--ui-line": "rgba(0,0,0,.15)",
    "--well": "rgba(0,0,0,.05)",
    "--well-2": "rgba(0,0,0,.035)",
  };
}

const varsBlock = (sel: string, v: Record<string, string>) => `${sel}{${Object.entries(v).map(([k, val]) => `${k}:${val}`).join(";")}}`;

/** Применяет токены бренда к самому интерфейсу: переменные CSS и шрифты. */
export function useBrandTheme(tokens: BrandTokens | undefined) {
  useLayoutEffect(() => {
    if (!tokens) return;
    const brand = tokensToCssVars(tokens);
    const typography = {
      "--font-text": brand["--font-text"],
      "--font-display": brand["--font-text"],
      "--font-mono": brand["--font-text"],
      "--tracking": brand["--tracking"],
      "--line-height": brand["--line-height"],
    };
    const v = { ...brand, ...typography, "--well": "rgba(0,0,0,.35)", "--well-2": "rgba(0,0,0,.24)" };
    let vars = document.getElementById("brand-vars") as HTMLStyleElement | null;
    if (!vars) {
      vars = document.createElement("style");
      vars.id = "brand-vars";
      document.head.appendChild(vars);
    }
    const css = varsBlock("html:not([data-theme='light'])", v) + varsBlock("html[data-theme='light']", { ...typography, ...lightVars(tokens) });
    if (vars.textContent !== css) vars.textContent = css;

    let style = document.getElementById("brand-fonts") as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement("style");
      style.id = "brand-fonts";
      document.head.appendChild(style);
    }
    const fcss = fontFaceCss(tokens, `${FILES}/brand`);
    if (style.textContent !== fcss) style.textContent = fcss;
  }, [tokens]);
}
