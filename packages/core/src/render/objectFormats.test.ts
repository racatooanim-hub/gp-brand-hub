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
