import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { FormatItem } from "../library";
import { layoutGeometry, layoutKeyFor, longPostData, longText, nextFreeId, safeRect, validateFormats, validateTemplate } from "./template";
import type { ListValue, Template, TextValue } from "./types";

const ROOT = path.resolve(__dirname, "../../../..");
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")) as T;
const formatsFile = readJson<{ items: FormatItem[] }>("formats/formats.json");
const formats = formatsFile.items;
const templates = fs
  .readdirSync(path.join(ROOT, "templates"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => readJson<Template>(`templates/${f}`));
const feature = templates.find((t) => t.id === "feature")!;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe("проверка шаблонов", () => {
  it("все шаблоны из папки проходят проверку", () => {
    for (const t of templates) expect(validateTemplate(t, formats), t.id).toEqual([]);
  });

  it("имя файла совпадает с id шаблона", () => {
    for (const f of fs.readdirSync(path.join(ROOT, "templates")).filter((n) => n.endsWith(".json"))) {
      expect(readJson<Template>(`templates/${f}`).id).toBe(f.replace(/\.json$/, ""));
    }
  });

  it("ловит плохой id, пустое название и занятое имя", () => {
    expect(validateTemplate({ ...clone(feature), id: "Плохой id" }, formats).join()).toMatch(/id/);
    expect(validateTemplate({ ...clone(feature), id: "formats" }, formats).join()).toMatch(/занят/);
    expect(validateTemplate({ ...clone(feature), title: " " }, formats).join()).toMatch(/названия/);
  });

  it("ловит неизвестный формат и формат без раскладки", () => {
    const t = clone(feature);
    t.formats = [...t.formats, "nope"];
    expect(validateTemplate(t, formats).join()).toMatch(/«nope» не найден/);
    const u = clone(feature);
    delete u.layouts.wide;
    expect(validateTemplate(u, formats).join()).toMatch(/нет раскладки/);
  });

  it("ловит слой со ссылкой на несуществующее поле и размер шрифта min > max", () => {
    const t = clone(feature);
    const stack = t.layouts.square!.elements.find((e) => e.type === "stack")!;
    if (stack.type !== "stack") throw new Error();
    stack.items[0].field = "ghost";
    stack.items[1].size = { max: 0.03, min: 0.05 };
    const errs = validateTemplate(t, formats).join("\n");
    expect(errs).toMatch(/нет поля «ghost»/);
    expect(errs).toMatch(/минимум больше нуля и не больше максимума/);
  });

  it("ловит повтор id поля и элемент в карточке без карточки", () => {
    const t = clone(feature);
    t.fields.push({ ...t.fields[0] });
    t.layouts.square!.elements = t.layouts.square!.elements.filter((e) => e.type !== "card");
    const errs = validateTemplate(t, formats).join("\n");
    expect(errs).toMatch(/встречается дважды/);
    expect(errs).toMatch(/карточки выше нет/);
  });
});

describe("проверка форматов", () => {
  it("текущий справочник корректен и покрывает все шаблоны", () => {
    expect(validateFormats(formatsFile, templates)).toEqual([]);
  });

  it("не даёт удалить формат, которым пользуется шаблон", () => {
    const f = clone(formatsFile);
    f.items = f.items.filter((x) => x.id !== "email");
    expect(validateFormats(f, templates).join()).toMatch(/нужен шаблону/);
  });

  it("ловит повтор id, плохой размер и зону без места", () => {
    const f = clone(formatsFile);
    f.items.push({ ...f.items[0] });
    f.items[1] = { ...f.items[1], width: 5 };
    f.items[2] = { ...f.items[2], safe: { top: 900, right: 0, bottom: 900, left: 0 } };
    const errs = validateFormats(f).join("\n");
    expect(errs).toMatch(/встречается дважды/);
    expect(errs).toMatch(/от 16 до 8000/);
    expect(errs).toMatch(/почти не оставляет места/);
  });
});

describe("тестовый текст и геометрия", () => {
  it("длинный текст упирается ровно в лимит поля", () => {
    expect(longText(44).length).toBeLessThanOrEqual(44);
    expect(longText(44).length).toBeGreaterThan(40);
    const d = longPostData(feature);
    const title = feature.fields.find((f) => f.id === "title")!;
    expect((d.fields.title as TextValue).ru.length).toBeGreaterThan((title.maxChars ?? 0) - 4);
    const changelog = templates.find((t) => t.id === "changelog")!;
    const items = changelog.fields.find((f) => f.type === "list")!;
    expect((longPostData(changelog).fields[items.id] as ListValue).ru).toHaveLength(items.maxItems!);
  });

  it("раскладка ищется по id формата, потом по классу", () => {
    const sq = formats.find((f) => f.id === "square")!;
    expect(layoutKeyFor(feature, sq)).toBe("square");
    const t = clone(feature);
    t.layouts.square_custom = t.layouts.square;
    expect(layoutKeyFor(t, { ...sq, id: "square_custom" })).toBe("square_custom");
  });

  it("геометрия: элементы карточки считаются от неё с отступом", () => {
    const sq = formats.find((f) => f.id === "square")!;
    const layout = feature.layouts.square!;
    const g = layoutGeometry(layout, sq);
    const safe = safeRect(sq);
    const ci = layout.elements.findIndex((e) => e.type === "card");
    const si = layout.elements.findIndex((e) => e.type === "stack" && e.parent === "card");
    expect(g[ci].base).toEqual(safe);
    const pad = (layout.pad ?? 0.045) * sq.width!;
    expect(g[si].parent).toBe("card");
    expect(g[si].base.x).toBeCloseTo(g[ci].rect.x + pad);
    expect(g[si].base.w).toBeCloseTo(g[ci].rect.w - pad * 2);
  });

  it("новый id для копии не занят", () => {
    expect(nextFreeId("feature", ["feature", "feature-2"])).toBe("feature-3");
    expect(nextFreeId("feature-3", ["feature"])).toBe("feature-2");
  });
});
