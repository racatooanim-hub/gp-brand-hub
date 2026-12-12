import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

/** Подтверждение внутри страницы. Системный confirm() в встроенном браузере сразу отвечает «Отмена», поэтому он не годится. */
type Ask = (text: string, opts?: { ok?: string; danger?: boolean }) => Promise<boolean>;
const ConfirmCtx = createContext<Ask>(async () => false);

export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [q, setQ] = useState<{ text: string; ok: string; danger: boolean } | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const ask = useCallback<Ask>(
    (text, opts) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setQ({ text, ok: opts?.ok ?? "Удалить", danger: opts?.danger ?? true });
      }),
    [],
  );
  const close = (v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setQ(null);
  };

  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {q && (
        <div className="modal-backdrop confirm-backdrop" onClick={() => close(false)} onKeyDown={(e) => e.key === "Escape" && close(false)}>
          <div className="modal confirm" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <p>{q.text}</p>
            <footer>
              <button className="btn ghost" onClick={() => close(false)}>Отмена</button>
              <button className={`btn ${q.danger ? "danger" : "primary"}`} autoFocus onClick={() => close(true)}>{q.ok}</button>
            </footer>
          </div>
        </div>
      )}
    </ConfirmCtx.Provider>
  );
}
