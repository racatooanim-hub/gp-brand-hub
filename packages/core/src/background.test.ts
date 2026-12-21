import { expect, it } from "vitest";
import { backgroundFile } from "./library";

it("сохраняет оригинал для старых постов, зелёной темы и одиночных картинок", () => {
  expect(backgroundFile("light", undefined)).toBe("image.webp");
  expect(backgroundFile("dark", "green", true)).toBe("preview.webp");
  expect(backgroundFile(undefined, "light")).toBe("image.webp");
});

it("выбирает одну палитру для превью и экспорта", () => {
  for (const native of ["light", "dark"] as const) {
    const other = native === "light" ? "dark" : "light";
    expect(backgroundFile(native, native)).toBe("image.webp");
    expect(backgroundFile(native, native, true)).toBe("preview.webp");
    expect(backgroundFile(native, other)).toBe("alternate.webp");
    expect(backgroundFile(native, other, true)).toBe("alternate-preview.webp");
  }
});
