import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildPrompt, interpolate } from "./generation";
import type { PromptCore, PromptDef } from "./generation";
import type { BrandTokens } from "./tokens";

const ROOT = path.resolve(__dirname, "../../..");
const read = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")) as T;
const brand = read<BrandTokens>("brand/brand.json");
const core = read<PromptCore>("prompts/core.json");
const bg = read<PromptDef>("prompts/background.json");

describe("сборка промпта", () => {
  it("подставляет токены бренда и запрос пользователя", () => {
    const p = buildPrompt({ brand, core, prompt: bg, subject: "стеклянные стрелки", layoutClass: "wide" });
    expect(p.text).toContain(brand.colors.primary);
    expect(p.text).toContain("стеклянные стрелки");
    expect(p.text).toContain("Wide 16:9");
    expect(p.missing).toEqual([]);
  });
  it("без запроса берёт тему по умолчанию", () => {
    const p = buildPrompt({ brand, core, prompt: bg, subject: "  ", layoutClass: "square" });
    expect(p.text).toContain(bg.defaultSubject!);
  });
  it("добавляет референсы и адаптацию только когда нужно", () => {
    const a = buildPrompt({ brand, core, prompt: bg, subject: "x", layoutClass: "tall" });
    expect(a.parts.map((x) => x.label)).not.toContain("Референсы");
    const b = buildPrompt({ brand, core, prompt: bg, subject: "x", layoutClass: "tall", refsCount: 2, adapt: true });
    expect(b.parts.map((x) => x.label)).toEqual(expect.arrayContaining(["Референсы", "Адаптация под формат"]));
    expect(b.text).toContain("2 reference image");
  });
  it("запоминает неизвестные переменные", () => {
    const miss: string[] = [];
    expect(interpolate("a {brand.nope} b", {}, miss)).toBe("a {brand.nope} b");
    expect(miss).toEqual(["brand.nope"]);
  });
  it("добавляет запрос в конец, если в промпте нет {subject}", () => {
    const p = buildPrompt({ brand, core, prompt: { ...bg, text: "Plain." }, subject: "стрелки", layoutClass: "square" });
    expect(p.text).toContain("Plain. стрелки");
  });
});
