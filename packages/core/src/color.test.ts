import { describe, expect, it } from "vitest";
import { colorFamily, contrastRatio, hexToRgb, rgbToCmyk, rgbToHex, wcag } from "./color";
import { contrastPairs, tokensToCssVars, type BrandTokens } from "./tokens";
import brand from "../../../brand/brand.json";

describe("color", () => {
  it("конвертирует HEX и обратно", () => {
    expect(hexToRgb("#3BE15A")).toEqual([59, 225, 90]);
    expect(hexToRgb("#fff")).toEqual([255, 255, 255]);
    expect(rgbToHex([59, 225, 90])).toBe("#3BE15A");
  });

  it("считает контраст по WCAG", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
    expect(wcag(4.6).aa).toBe(true);
    expect(wcag(4.6).aaa).toBe(false);
  });

  it("считает CMYK", () => {
    expect(rgbToCmyk("#000000")).toEqual([0, 0, 0, 100]);
    expect(rgbToCmyk("#FFFFFF")).toEqual([0, 0, 0, 0]);
  });

  it("определяет семейство цвета", () => {
    expect(colorFamily("#3BE15A")).toBe("green");
    expect(colorFamily("#0E110F")).toBe("neutral");
    expect(colorFamily("#3B82F6")).toBe("blue");
  });
});

describe("tokens", () => {
  const t = brand as unknown as BrandTokens;
  it("превращает brand.json в CSS-переменные", () => {
    const v = tokensToCssVars(t);
    expect(v["--c-primary"]).toBe(t.colors.primary);
    expect(v["--c-product-white-label"]).toBe(t.colors.product.whiteLabel);
    expect(v["--r-m"]).toBe(`${t.radius.m}px`);
  });

  it("проверяет контраст всех пар из brand.json", () => {
    const pairs = contrastPairs(t);
    expect(pairs.length).toBeGreaterThan(8);
    expect(pairs.find((p) => p.label === "Текст на фоне")?.aaa).toBe(true);
  });
});
