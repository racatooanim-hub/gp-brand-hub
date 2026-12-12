import { useCallback, useRef, useState } from "react";

/** Undo/redo со склейкой быстрых правок (набор текста, движение ползунка) в один шаг. */
export function useHistory<T>() {
  const ref = useRef<{ past: T[]; present: T | null; future: T[] }>({ past: [], present: null, future: [] });
  const last = useRef(0);
  const [, tick] = useState(0);
  const bump = () => tick((n) => n + 1);

  const reset = useCallback((value: T | null) => {
    ref.current = { past: [], present: value, future: [] };
    last.current = 0;
    bump();
  }, []);

  const set = useCallback((next: T | ((prev: T) => T), opts?: { separate?: boolean }) => {
    const s = ref.current;
    if (s.present == null) return;
    const value = typeof next === "function" ? (next as (p: T) => T)(s.present) : next;
    const now = Date.now();
    const merge = !opts?.separate && now - last.current < 800 && s.past.length > 0;
    last.current = now;
    ref.current = { past: merge ? s.past : [...s.past, s.present].slice(-100), present: value, future: [] };
    bump();
  }, []);

  const undo = useCallback(() => {
    const s = ref.current;
    if (!s.past.length || s.present == null) return;
    ref.current = { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] };
    last.current = 0;
    bump();
  }, []);

  const redo = useCallback(() => {
    const s = ref.current;
    if (!s.future.length || s.present == null) return;
    ref.current = { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) };
    last.current = 0;
    bump();
  }, []);

  return {
    value: ref.current.present,
    set,
    reset,
    undo,
    redo,
    canUndo: ref.current.past.length > 0,
    canRedo: ref.current.future.length > 0,
  };
}
