// Журнал изменений в D1: docs kind="change", id — обратная метка времени для сортировки.
import type { Env } from "./store";
import { putDoc, listDocs } from "./store";

export interface ChangeEntry {
  ts: string;
  who: string;
  what: string;
  summary: string;
}

const CAP = 500;

export async function logChange(env: Env, what: string, summary: string, who: string): Promise<void> {
  const entry: ChangeEntry = { ts: new Date().toISOString(), who, what, summary };
  // id по убыванию времени: лексикографическая сортировка = сначала свежие
  const id = `${String(9e13 - Date.now())}${Math.random().toString(36).slice(2, 8)}`;
  await putDoc(env, "change", id, entry);
  const { results } = await env.DB.prepare("SELECT id FROM docs WHERE kind = 'change' ORDER BY id DESC LIMIT -1 OFFSET ?").bind(CAP).all<{ id: string }>();
  for (const r of results ?? []) await env.DB.prepare("DELETE FROM docs WHERE kind = 'change' AND id = ?").bind(r.id).run();
}

export async function readChanges(env: Env, limit = 50): Promise<ChangeEntry[]> {
  const { results } = await env.DB.prepare("SELECT data FROM docs WHERE kind = 'change' ORDER BY id LIMIT ?").bind(limit).all<{ data: string }>();
  return (results ?? []).map((r) => JSON.parse(r.data) as ChangeEntry);
}

/** Пути, значения которых отличаются между двумя JSON-объектами (как на Node-сервере). */
export function diffPaths(a: unknown, b: unknown, prefix = "", out: string[] = []): string[] {
  if (out.length >= 8) return out;
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  if (isObj(a) && isObj(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      diffPaths(a[key], b[key], prefix ? `${prefix}.${key}` : key, out);
    }
  } else if (JSON.stringify(a) !== JSON.stringify(b)) {
    out.push(prefix || "(корень)");
  }
  return out;
}

export const prettyJson = (v: unknown) => JSON.stringify(v, null, 2);

// listDocs re-export для роутов
export { listDocs };
