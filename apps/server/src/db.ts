import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DIRS } from "./config";

fs.mkdirSync(DIRS.data, { recursive: true });
export const db = new DatabaseSync(path.join(DIRS.data, "app.db"));

db.exec(`
  PRAGMA journal_mode = WAL;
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
  CREATE TABLE IF NOT EXISTS generations (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    provider TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '',
    prompt_id TEXT NOT NULL,
    prompt_version INTEGER NOT NULL DEFAULT 1,
    mode TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '',
    format_ids TEXT NOT NULL DEFAULT '[]',
    prompt TEXT NOT NULL DEFAULT '',
    refs TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL,
    error TEXT NOT NULL DEFAULT '',
    cost_usd REAL NOT NULL DEFAULT 0,
    asset_ids TEXT NOT NULL DEFAULT '[]'
  );
`);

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
  remove(id: string): boolean {
    return Number(db.prepare("DELETE FROM drafts WHERE id = ?").run(id).changes) > 0;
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

// ── Журнал генераций ──────────────────────────────────────────────────────────
import type { GenerationDto } from "@gp/core";

function toGeneration(r: any): GenerationDto {
  return {
    id: r.id,
    createdAt: r.created_at,
    author: r.author,
    provider: r.provider,
    model: r.model,
    promptId: r.prompt_id,
    promptVersion: r.prompt_version,
    mode: r.mode,
    subject: r.subject,
    formatIds: JSON.parse(r.format_ids),
    prompt: r.prompt,
    refs: JSON.parse(r.refs),
    status: r.status,
    error: r.error,
    costUsd: r.cost_usd,
    assetIds: JSON.parse(r.asset_ids),
  };
}

export const generations = {
  list(limit = 100): GenerationDto[] {
    return db.prepare("SELECT * FROM generations ORDER BY created_at DESC LIMIT ?").all(limit).map(toGeneration);
  },
  get(id: string): GenerationDto | null {
    const r = db.prepare("SELECT * FROM generations WHERE id = ?").get(id);
    return r ? toGeneration(r) : null;
  },
  create(g: Omit<GenerationDto, "id" | "createdAt" | "error" | "costUsd" | "assetIds" | "status">): GenerationDto {
    const id = newId("g");
    db.prepare(
      `INSERT INTO generations (id, created_at, author, provider, model, prompt_id, prompt_version, mode, subject, format_ids, prompt, refs, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'running')`,
    ).run(id, new Date().toISOString(), g.author, g.provider, g.model, g.promptId, g.promptVersion, g.mode, g.subject, JSON.stringify(g.formatIds), g.prompt, JSON.stringify(g.refs));
    return generations.get(id)!;
  },
  finish(id: string, patch: { status: "ok" | "error"; error?: string; costUsd?: number; assetIds?: string[]; model?: string }) {
    db.prepare("UPDATE generations SET status = ?, error = ?, cost_usd = ?, asset_ids = ?, model = COALESCE(?, model) WHERE id = ?").run(
      patch.status,
      patch.error ?? "",
      patch.costUsd ?? 0,
      JSON.stringify(patch.assetIds ?? []),
      patch.model ?? null,
      id,
    );
  },
  /** Сколько картинок и денег ушло с начала периода (ISO-дата). Считаем успешные и идущие сейчас. */
  usageSince(iso: string): { images: number; spent: number } {
    const rows = db
      .prepare("SELECT asset_ids, format_ids, status, cost_usd FROM generations WHERE created_at >= ? AND status IN ('ok','running')")
      .all(iso) as any[];
    let images = 0;
    let spent = 0;
    for (const r of rows) {
      images += r.status === "ok" ? JSON.parse(r.asset_ids).length : 1;
      spent += r.cost_usd;
    }
    return { images, spent };
  },
  failRunning(reason: string) {
    db.prepare("UPDATE generations SET status = 'error', error = ? WHERE status = 'running'").run(reason);
  },
};
