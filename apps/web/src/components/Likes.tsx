import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, STATIC } from "../api";
import { useToast } from "../toast";

const Likes = createContext<{ ids: Set<string> | null; toggle: (key: string) => void } | null>(null);

export function LikesProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<Set<string> | null>(null);
  const pending = useRef(new Set<string>());
  const toast = useToast();

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const keys = STATIC ? JSON.parse(localStorage.getItem("gp.likes") ?? "[]") : await api<string[]>("/api/likes");
        if (active) setIds(new Set(keys));
      } catch {
        if (active) toast("Не удалось загрузить избранное", "error");
      }
    }
    void load();
    return () => { active = false; };
  }, [toast]);

  async function toggle(key: string) {
    if (!ids || pending.current.has(key)) return;
    pending.current.add(key);
    const liked = !ids.has(key);
    function change(current: Set<string> | null) {
      const next = new Set(current);
      if (liked) next.add(key);
      else next.delete(key);
      return next;
    }
    try {
      if (STATIC) localStorage.setItem("gp.likes", JSON.stringify([...change(ids)]));
      else await api("/api/likes/" + encodeURIComponent(key), {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ liked }),
      });
      setIds(change);
    } catch {
      toast("Не удалось сохранить отметку", "error");
    } finally {
      pending.current.delete(key);
    }
  }

  return <Likes.Provider value={{ ids, toggle }}>{children}</Likes.Provider>;
}

export function Like({ kind, id }: { kind: "asset" | "draft" | "export"; id: string }) {
  const { ids, toggle } = useContext(Likes)!;
  const key = kind + ":" + id;
  const liked = ids?.has(key) ?? false;
  const label = liked ? "Убрать из избранного" : "Добавить в избранное";
  return (
    <button type="button" className="like" disabled={!ids} title={label} aria-label={label} aria-pressed={liked} onClick={() => toggle(key)}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill={liked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 21 3.6 12.6C-2 7 6.1-.7 11 4.6l1 1 1-1C17.9-.7 26 7 20.4 12.6Z" />
      </svg>
    </button>
  );
}
