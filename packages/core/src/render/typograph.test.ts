import { describe, expect, it } from "vitest";
import { isHangingWord, slugify, typograph } from "./typograph";

const N = " ";

describe("typograph", () => {
  it("сохраняет ручные переносы внутри выделения и между числами", () => {
    expect(typograph("*Новый\nгод*")).toBe("*Новый\nгод*");
    expect(typograph("31 -\n10", "en")).toBe("31 —\n10");
    expect(typograph("31-\n10")).toBe("31-\n10");
  });

  it("ставит ёлочки и вложенные кавычки", () => {
    expect(typograph('Игра "Космос" вышла', "ru")).toBe("Игра «Космос» вышла");
    expect(typograph('Он сказал "привет "мир""', "ru")).toContain("«привет „мир“»");
  });

  it("добавляет неразрывный пробел после предлогов и союзов", () => {
    expect(typograph("Вход в игру и на сайт", "ru")).toBe(`Вход в${N}игру и${N}на${N}сайт`);
  });

  it("заменяет дефис на тире и склеивает числа", () => {
    expect(typograph("SDK - это просто", "ru")).toContain("SDK");
    expect(typograph("SDK - это просто", "ru")).toContain("— это");
    expect(typograph("с 10-12 сентября", "ru")).toContain("10–12");
  });

  it("число с единицей не разрывается", () => {
    expect(typograph("5 лет GamePush", "ru")).toBe(`5${N}лет GamePush`);
  });

  it("повторное применение ничего не ломает", () => {
    const once = typograph('Вход в "игру" - просто', "ru");
    expect(typograph(once, "ru")).toBe(once);
  });

  it("английские кавычки и артикли", () => {
    expect(typograph('The "new" SDK', "en")).toBe(`The${N}“new” SDK`);
  });

  it("находит висячие предлоги", () => {
    expect(isHangingWord("в", "ru")).toBe(true);
    expect(isHangingWord("игру", "ru")).toBe(false);
    expect(isHangingWord("the,", "en")).toBe(true);
  });

  it("делает имя файла из русского названия", () => {
    expect(slugify("Новые способы авторизации!")).toBe("novye-sposoby-avtorizacii");
    expect(slugify("???")).toBe("post");
  });
});
