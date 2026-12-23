import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CLOUD } from "./api";
import { publishedModule } from "./cloud/release";

interface LiveState {
  connected: boolean;
  update?: string;
  versions: Record<string, number>;
}

const LiveCtx = createContext<LiveState>({ connected: false, versions: {} });

/** Одно SSE-соединение на всё приложение. Каждое событие поднимает версию своей темы. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LiveState>({ connected: false, versions: {} });
  const wasConnected = useRef(false);
  const [update, setUpdate] = useState<string>();

  useEffect(() => {
    // В облачной версии нет SSE: данные перечитываются при возврате во вкладку и раз в минуту
    if (CLOUD) {
      const bump = () =>
        setState((s) => {
          const versions = { ...s.versions };
          for (const t of ["brand", "assets", "templates", "prompts", "drafts", "exports", "pipeline", "profiles", "likes"]) versions[t] = (versions[t] ?? 0) + 1;
          return { ...s, versions, connected: true };
        });
      const running = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute("src");
      let request: AbortController | undefined;
      let lastCheck = 0;
      const refresh = () => {
        if (document.hidden || Date.now() - lastCheck < 500) return;
        lastCheck = Date.now();
        bump();
        if (!running || request) return;
        const controller = new AbortController();
        request = controller;
        const timeout = window.setTimeout(() => controller.abort(), 12000);
        void publishedModule(controller.signal).then(entry => {
          if (entry && !controller.signal.aborted) setUpdate(entry === running ? undefined : entry);
        }).catch(() => {}).finally(() => {
          window.clearTimeout(timeout);
          request = undefined;
        });
      };
      const poll = window.setInterval(refresh, 60000);
      window.addEventListener("focus", refresh);
      window.addEventListener("online", refresh);
      document.addEventListener("visibilitychange", refresh);
      setState((s) => ({ ...s, connected: true }));
      return () => {
        request?.abort();
        window.clearInterval(poll);
        window.removeEventListener("focus", refresh);
        window.removeEventListener("online", refresh);
        document.removeEventListener("visibilitychange", refresh);
      };
    }
    let es: EventSource | null = null;
    let retry: number | undefined;
    let watchdog: number | undefined;
    let stopped = false;

    const bump = (topics: string[]) =>
      setState((s) => {
        const versions = { ...s.versions };
        for (const t of topics) versions[t] = (versions[t] ?? 0) + 1;
        return { ...s, versions };
      });

    // Сервер шлёт ping каждые 15 с. Тишина дольше 40 с значит, что соединение зависло.
    const arm = () => {
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => reconnect(), 40000);
    };
    const reconnect = () => {
      es?.close();
      setState((s) => ({ ...s, connected: false }));
      window.clearTimeout(retry);
      if (!stopped) retry = window.setTimeout(connect, 2000);
    };
    const connect = () => {
      es = new EventSource("/api/events");
      arm();
      es.addEventListener("hello", () => {
        setState((s) => ({ ...s, connected: true }));
        // После обрыва связи могли пропустить изменения
        if (wasConnected.current) bump(["brand", "assets", "templates", "prompts", "motion", "drafts", "profiles", "likes"]);
        wasConnected.current = true;
        arm();
      });
      es.addEventListener("ping", arm);
      es.addEventListener("change", (e) => {
        const { topic } = JSON.parse((e as MessageEvent).data) as { topic: string };
        bump([topic]);
        arm();
      });
      // EventSource сам не переподключается, если сервер ответил ошибкой (например, был перезапущен)
      es.onerror = () => reconnect();
    };

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      window.clearTimeout(watchdog);
      es?.close();
    };
  }, []);

  return <LiveCtx.Provider value={{...state, update}}>{children}</LiveCtx.Provider>;
}

export const useRelease = () => useContext(LiveCtx).update;
export const useConnected = () => useContext(LiveCtx).connected;

/** Загружает данные и перезагружает их, когда сервер сообщает об изменении темы. */
export function useLive<T>(topics: string | string[], fetcher: () => Promise<T>) {
  const { versions } = useContext(LiveCtx);
  const list = Array.isArray(topics) ? topics : [topics];
  const stamp = list.map((t) => versions[t] ?? 0).join(".");
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    let alive = true;
    fetcherRef
      .current()
      .then((d) => {
        if (alive) {
          setData(d);
          setError(null);
        }
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [stamp, manual]);

  const reload = useCallback(() => setManual((n) => n + 1), []);
  return { data, error, reload, setData };
}
