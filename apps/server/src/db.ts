import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DIRS } from "./config";

fs.mkdirSync(DIRS.data, { recursive: true });
export const db = new DatabaseSync(path.join(DIRS.data, "app.db"));

const oldLikes = db.prepare("PRAGMA table_info(likes)").all();
if (oldLikes.length && !oldLikes.some((col) => col.name === "login")) {
  db.exec(`
    BEGIN;
    ALTER TABLE likes RENAME TO likes_old;
    CREATE TABLE likes (login TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (login, id));
    INSERT INTO likes (login, id) SELECT 'local', id FROM likes_old;
    DROP TABLE likes_old;
    COMMIT;
  `);
}

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS likes (login TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (login, id));
  CREATE TABLE IF NOT EXISTS profiles (
    login TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    avatar TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS drafts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    template_id TEXT NOT NULL,
    data TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS exports (
    id TEXT PRIMARY KEY,
    draft_id TEXT,
    name TEXT NOT NULL DEFAULT '',
    template_id TEXT NOT NULL,
    data TEXT NOT NULL,
    files TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
`);

for (const col of ["archived_at", "archived_by"]) {
  if (!db.prepare("PRAGMA table_info(drafts)").all().some((c) => c.name === col)) {
    db.exec(`ALTER TABLE drafts ADD COLUMN ${col} TEXT`);
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface DraftRow {
  id: string;
  name: string;
  templateId: string;
  data: unknown;
  author: string;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  archivedBy: string | null;
}

function toDraft(r: any): DraftRow {
  return {
    id: r.id,
    name: r.name,
    templateId: r.template_id,
    data: JSON.parse(r.data),
    author: r.author,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    archivedAt: r.archived_at ?? null,
    archivedBy: r.archived_by ?? null,
  };
}

export const drafts = {
  list(): DraftRow[] {
    return db.prepare("SELECT * FROM drafts ORDER BY updated_at DESC LIMIT 200").all().map(toDraft);
  },
  get(id: string): DraftRow | null {
    const r = db.prepare("SELECT * FROM drafts WHERE id = ?").get(id);
    return r ? toDraft(r) : null;
  },
  create(input: { name?: string; templateId: string; data: unknown; author?: string }): DraftRow {
    const id = newId("d");
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO drafts (id, name, template_id, data, author, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
    ).run(id, input.name ?? "", input.templateId, JSON.stringify(input.data ?? {}), input.author ?? "", now, now);
    return drafts.get(id)!;
  },
  update(id: string, input: { name?: string; templateId?: string; data?: unknown }): DraftRow | null {
    const cur = drafts.get(id);
    if (!cur) return null;
    db.prepare("UPDATE drafts SET name = ?, template_id = ?, data = ?, updated_at = ? WHERE id = ?").run(
      input.name ?? cur.name,
      input.templateId ?? cur.templateId,
      JSON.stringify(input.data ?? cur.data),
      new Date().toISOString(),
      id,
    );
    return drafts.get(id);
  },
  /** by = null — вернуть из архива */
  setArchived(id: string, by: string | null): DraftRow | null {
    const cur = drafts.get(id);
    if (!cur) return null;
    db.prepare("UPDATE drafts SET archived_at = ?, archived_by = ? WHERE id = ?").run(by ? new Date().toISOString() : null, by, id);
    return drafts.get(id);
  },
  remove(id: string): boolean {
    return Number(db.prepare("DELETE FROM drafts WHERE id = ? AND archived_at IS NOT NULL").run(id).changes) > 0;
  },
};

export interface ExportFile {
  name: string;
  size: number;
  format: string;
  lang: string;
}

export interface ExportRow {
  id: string;
  draftId: string | null;
  name: string;
  templateId: string;
  data: unknown;
  files: ExportFile[];
  author: string;
  createdAt: string;
}

function toExport(r: any): ExportRow {
  return {
    id: r.id,
    draftId: r.draft_id,
    name: r.name,
    templateId: r.template_id,
    data: JSON.parse(r.data),
    files: JSON.parse(r.files),
    author: r.author,
    createdAt: r.created_at,
  };
}

export const exportsTable = {
  list(limit = 100): ExportRow[] {
    return db.prepare("SELECT * FROM exports ORDER BY created_at DESC LIMIT ?").all(limit).map(toExport);
  },
  get(id: string): ExportRow | null {
    const r = db.prepare("SELECT * FROM exports WHERE id = ?").get(id);
    return r ? toExport(r) : null;
  },
  remove(id: string): boolean {
    return Number(db.prepare("DELETE FROM exports WHERE id = ?").run(id).changes) > 0;
  },
  create(id: string, input: Omit<ExportRow, "id" | "createdAt">): ExportRow {
    db.prepare(
      "INSERT INTO exports (id, draft_id, name, template_id, data, files, author, created_at) VALUES (?,?,?,?,?,?,?,?)",
    ).run(
      id,
      input.draftId,
      input.name,
      input.templateId,
      JSON.stringify(input.data),
      JSON.stringify(input.files),
      input.author,
      new Date().toISOString(),
    );
    return exportsTable.get(id)!;
  },
};
