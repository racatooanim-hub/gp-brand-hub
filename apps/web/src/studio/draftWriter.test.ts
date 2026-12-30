import {afterEach, expect, it, vi} from "vitest";
import {afterDraftSave, draftWriter, flushOnLeave} from "./draftWriter";
import {entryModule} from "../cloud/release";

afterEach(()=>{ vi.useRealTimers(); });

it("выделяет версию из HTML облачной сборки и игнорирует страницы ошибок",()=>{
  expect(entryModule('<script type="module" crossorigin src="/assets/index-abC12_.js"></script>')).toBe("/assets/index-abC12_.js");
  expect(entryModule('<h1>Offline</h1>')).toBeUndefined();
});

it("не сохраняет при загрузке и отмене до отправки", async()=>{
  vi.useFakeTimers();
  const write = vi.fn(async (_v:string)=>{});
  const writer = draftWriter(write,vi.fn());
  writer.init("A");
  writer.change("B");
  writer.change("A");
  await vi.runAllTimersAsync();
  expect(writer.dirty()).toBe(false);
  expect(write).not.toHaveBeenCalled();
});

it("не разрешает обновление до записи последних правок в порядке ввода",async()=>{
  let finish!: () => void;
  const first = new Promise<void>(resolve=>{finish=resolve});
  const write = vi.fn(async (_s:string)=>{}).mockReturnValueOnce(first);
  const state = vi.fn();
  const writer = draftWriter(write,state);
  writer.init("A");
  writer.change("B");
  const pending = writer.flush();
  writer.change("C");
  writer.change("A");
  expect(writer.flush()).toBe(pending);
  expect(write).toHaveBeenCalledTimes(1);
  expect(writer.dirty()).toBe(true);
  finish();
  await pending;
  expect(write.mock.calls).toEqual([["B"],["A"]]);
  expect(state).toHaveBeenLastCalledWith("saved");
  expect(writer.dirty()).toBe(false);
});

it("при сбое остаётся несохранённым до успешного повтора", async()=>{
  const write = vi.fn(async (_s:string)=>{}).mockRejectedValueOnce(Error("offline"));
  const state = vi.fn();
  const writer = draftWriter(write,state);
  writer.init("A");
  writer.change("B");
  await writer.flush();
  expect(writer.dirty()).toBe(true);
  expect(state).toHaveBeenLastCalledWith("error");
  await writer.flush();
  expect(write.mock.calls).toEqual([["B"],["B"]]);
  expect(writer.dirty()).toBe(false);
});

it("ждёт последнюю позицию модели при выходе в студию и повторном открытии", async () => {
  let finish!: () => void;
  let stored = "corner";
  const slow = new Promise<void>(resolve => { finish = resolve; });
  const writer = draftWriter<string>(async value => { await slow; stored = value; }, vi.fn());
  writer.init(stored);
  writer.change("slot");
  void writer.flush();
  writer.change("free");
  flushOnLeave("santa", writer);
  const list = afterDraftSave(async () => stored);
  const draft = afterDraftSave(async () => stored, "santa");
  expect(await afterDraftSave(async () => stored, "other")).toBe("corner");
  finish();
  expect(await Promise.all([list, draft])).toEqual(["free", "free"]);
});
