import { useLayoutEffect } from "react";
import { fontFaceCss, tokensToCssVars, type BrandTokens } from "@gp/core";
import { FILES } from "./api";

/** Применяет токены бренда к самому интерфейсу: переменные CSS и шрифты. */
export function useBrandTheme(tokens: BrandTokens | undefined) {
  useLayoutEffect(() => {
    if (!tokens) return;
    const root = document.documentElement;
    for (const [k, v] of Object.entries(tokensToCssVars(tokens))) root.style.setProperty(k, v);

    let style = document.getElementById("brand-fonts") as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement("style");
      style.id = "brand-fonts";
      document.head.appendChild(style);
    }
    const css = fontFaceCss(tokens, `${FILES}/brand`);
    if (style.textContent !== css) style.textContent = css;
  }, [tokens]);
}
