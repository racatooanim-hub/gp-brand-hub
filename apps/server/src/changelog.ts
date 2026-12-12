import fs from "node:fs";
import path from "node:path";
import { DIRS } from "./config";

const FILE = path.join(DIRS.data, "changelog.jsonl");

export interface ChangeEntry {
  ts: string;
  who: string;
  what: string;
  summary: string;
}

export async function logChange(what: string, summary: string, who = "локально"): Promise<void> {
  await fs.promises.mkdir(DIRS.data, { recursive: true });
  const entry: ChangeEntry = { ts: new Date().toISOString(), who, what, summary };
  await fs.promises.appendFile(FILE, JSON.stringify(entry) + "\n", "utf8");
}

export async function readChanges(limit = 50): Promise<ChangeEntry[]> {
  try {
    const raw = await fs.promises.readFile(FILE, "utf8");
    return raw
      .split("\n")
      .filter(Boolean)
      .slice(-limit)
      .reverse()
      .map((l) => JSON.parse(l) as ChangeEntry);
  } catch {
    return [];
  }
}

/** Пути, значения которых отличаются между двумя JSON-объектами. */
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
