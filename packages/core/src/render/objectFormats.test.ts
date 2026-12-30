import { describe, expect, it } from "vitest";
import { changeObject, objectForFormat, objectsForFormat } from "./objectFormats";
import type { AssetRef, ExtraImage } from "./types";
import { defaultPostData } from "./post";
import { renderPost } from "./engine";
import { createCanvas } from "@napi-rs/canvas";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (file: string) => JSON.parse(readFileSync(resolve(__dirname, "../../../..", file), "utf8"));
const template = read("templates/new-feature.json");
const brand = read("brand/brand.json");
const formats = read("formats/formats.json").items;
const model: AssetRef = { assetId: "cube", dx: 0, dy: 0, scale: 1 };

describe("объекты по форматам", () => {
  it("сохраняет независимые позиции и возвращает общую после сброса", () => {
    let ref = changeObject(model, "story", { dx: .2, scale: 1.4 });
    ref = changeObject(ref, "wide", { dy: -.25 });
    ref = changeObject(ref, "", { dx: -.1 });
    ref = JSON.parse(JSON.stringify(ref));
    expect(objectForFormat(ref, "story")).toMatchObject({ dx: .2, scale: 1.4 });
    expect(objectForFormat(ref, "wide")).toMatchObject({ dx: 0, dy: -.25 });
    expect(objectForFormat(ref, "square").dx).toBe(-.1);
    expect(objectForFormat(changeObject(ref, "story", null), "story").dx).toBe(-.1);
    expect(model.dx).toBe(0);
  });

  it("позволяет отключить слот или свободное размещение только в одном формате", () => {
    const extra: ExtraImage = { id: "one", assetId: "cube", slot: "br", x: .5, y: .5, size: .4 };
    const data = defaultPostData(template);
    data.extras = [changeObject(extra, "story", { slot: undefined, x: .3 })];
    data.fields.object = changeObject({ ...model, place: { mode: "free", size: .6 } } as AssetRef, "story", { place: undefined });
    const saved = JSON.parse(JSON.stringify(data));
    const story = objectsForFormat(saved, "story");
    expect(story.extras![0].slot).toBeUndefined();
    expect(story.extras![0]).toMatchObject({ id: "one", x: .3 });
    expect((story.fields.object as AssetRef).place).toBeUndefined();
    expect(objectsForFormat(saved, "wide").extras![0].slot).toBe("br");
    expect(saved.fields.object.place.mode).toBe("free");
  });

  it.each([["wide", "slot"], ["wide", "free"], ["square", "free"]] as const)("рисует модель поверх и под текстом · %s · %s", (id, mode) => {
    const template = read("templates/service-notice.json");
    const format = formats.find((f: { id: string }) => f.id === id);
    const img = createCanvas(100, 100);
    const ctx = img.getContext("2d");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 100, 100);
    const data = defaultPostData(template);
    data.fields.title = { ru: "С Новым Годом!", en: "" };
    data.fields.date = { ru: "*2027*", en: "" };
    data.highlightStyles = { date: "marker" };
    data.grainOn = false;
    for (const front of [false, true]) {
      const place: AssetRef["place"] = mode === "slot"
        ? { mode, slot: "br", size: .6 }
        : { mode, x: .5, y: .7, size: .6 };
      data.fields.model = changeObject(model, id, { place, front });
      const saved = JSON.parse(JSON.stringify(data));
      const canvas = createCanvas(format.width, format.height);
      const output = canvas.getContext("2d");
      renderPost(output, { createCanvas }, { format, brand, data: saved, template, lang: "ru", images: { cube: img }, assets: {}, logos: {} });
      const x = mode === "slot" ? format.width - 180 : format.width / 2 + 150;
      expect([...output.getImageData(x, Math.round(format.height * .7), 1, 1).data]).toEqual([255, 0, 0, 255]);
    }
  });

  it.each(["square", "portrait", "story", "wide"])("вписывает цельную модель в свободное место · %s", id => {
    const template = read("templates/service-notice.json");
    const format = formats.find((f: { id: string }) => f.id === id);
    const img = createCanvas(120, 120);
    const ctx = img.getContext("2d");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 120, 120);
    const data = defaultPostData(template);
    data.fields.date = { ru: "*2027*", en: "" };
    data.highlightStyles = { date: "marker" };
    data.grainOn = false;
    const { width, height, safe } = format;
    function bounds(title: string, dx = 0) {
      data.fields.title = { ru: title, en: "" };
      data.fields.model = { ...model, dx };
      const canvas = createCanvas(width, height);
      renderPost(canvas.getContext("2d"), { createCanvas }, { format, brand, data, template, lang: "ru", images: { cube: img }, assets: {}, logos: {} });
      const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
      let left = width, right = 0, top = height, bottom = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] !== 255 || pixels[i + 1] !== 0 || pixels[i + 2] !== 0) continue;
        const x = (i / 4) % width, y = Math.floor(i / 4 / width);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
      return { x: (left + right + 1) / 2, top, bottom, right };
    }
    const box = bounds("С Новым Годом!");
    expect(box.bottom - box.top).toBeGreaterThan(height * .25);
    expect(box.bottom).toBeLessThanOrEqual(height - safe.bottom);
    expect(box.right).toBeLessThanOrEqual(width - safe.right);
    if (id === "wide") {
      expect(box.x).toBeGreaterThan(width * .65);
    } else {
      expect(box.x).toBeCloseTo(width / 2, 0);
      expect(box.top).toBeGreaterThan(safe.top + 180);
      expect(bounds("С Новым\nГодом!").top).toBeGreaterThan(box.top);
      expect(bounds("С Новым Годом!", .01).x - box.x).toBeLessThan(20);
    }
  });

  it("сдвигает объект в сторис без изменения других форматов", () => {
    const img = createCanvas(120, 100);
    const c = img.getContext("2d");
    c.fillStyle = "#ff0000";
    c.fillRect(0, 0, 120, 100);
    const render = (id: string, ref: AssetRef) => {
      const format = formats.find((f: { id: string }) => f.id === id);
      const data = defaultPostData(template);
      data.fields.object = ref;
      data.grainOn = false;
      const canvas = createCanvas(format.width, format.height);
      renderPost(canvas.getContext("2d"), { createCanvas }, { format, brand, data, template, lang: "ru", images: { cube: img }, assets: {}, logos: {} });
      return canvas.data();
    };
    const moved = changeObject(model, "story", { dx: .2 });
    for (const id of ["square", "wide", "story"]) {
      expect(render(id, model).equals(render(id, moved))).toBe(id !== "story");
    }
  }, 30000);
});
