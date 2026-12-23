import path from "node:path";
import chokidar from "chokidar";
import { DIRS, ROOT } from "./config";

export type Topic = "brand" | "assets" | "templates" | "prompts" | "motion" | "pipeline" | "drafts" | "profiles" | "likes";

type Listener = (topic: Topic, file: string) => void;
const listeners = new Set<Listener>();

/** Сообщить подписчикам об изменении, которое не видно по файлам (например, правки в базе). */
export function emit(topic: Topic, file = ""): void {
  for (const fn of listeners) fn(topic, file);
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function topicFor(rel: string): Topic | null {
  const parts = rel.split(/[\\/]/);
  switch (parts[0]) {
    case "brand":
    case "formats":
      return "brand";
    case "templates":
      return "templates";
    case "prompts":
      return "prompts";
    case "motion":
      return "brand";
    case "library":
      // Реагируем только на meta.json: он пишется последним, когда ассет уже готов
      return parts[parts.length - 1] === "meta.json" ? "assets" : null;
    default:
      return null;
  }
}

/** Следит за папками бренда и библиотеки и сообщает подписчикам, что изменилось. */
export function startWatcher(): void {
  const timers = new Map<Topic, NodeJS.Timeout>();
  const notify = (topic: Topic, file: string) => {
    clearTimeout(timers.get(topic));
    timers.set(
      topic,
      setTimeout(() => {
        for (const fn of listeners) fn(topic, file);
      }, 150),
    );
  };

  const watcher = chokidar.watch(
    [DIRS.brand, DIRS.formats, DIRS.templates, DIRS.prompts, DIRS.motion, DIRS.assets],
    {
      ignoreInitial: true,
      ignored: (p) => /\.tmp$/.test(p),
      awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
    },
  );
  watcher.on("all", (_event, file) => {
    const rel = path.relative(ROOT, file);
    const topic = topicFor(rel);
    if (topic) notify(topic, rel.replace(/\\/g, "/"));
  });
  watcher.on("error", (err) => console.error("watcher:", err));
}
