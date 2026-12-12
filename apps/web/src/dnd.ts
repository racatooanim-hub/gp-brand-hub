import { useState, type DragEvent } from "react";

/** Новый порядок списка: элемент с индексом from переезжает на место to. */
export function moveInList<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

/**
 * Перетаскивание элементов списка зажатой мышью (HTML5 drag and drop).
 * item(i) отдаёт свойства для строки: её можно взять и на неё можно бросить.
 * Класс drop-before / drop-after показывает, куда встанет элемент.
 */
export function useDragReorder(onMove: (from: number, to: number) => void, enabled = true) {
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const end = () => {
    setDrag(null);
    setOver(null);
  };
  const item = (i: number) => ({
    draggable: enabled,
    className: drag === i ? "dnd dragging" : over === i && drag !== null && drag !== i ? `dnd ${drag < i ? "drop-after" : "drop-before"}` : "dnd",
    onDragStart: (e: DragEvent) => {
      e.stopPropagation();
      setDrag(i);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(i));
    },
    onDragOver: (e: DragEvent) => {
      if (drag === null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (over !== i) setOver(i);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (drag !== null && drag !== i) onMove(drag, i);
      end();
    },
    onDragEnd: end,
  });
  return { item, dragging: drag !== null };
}
