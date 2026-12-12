/**
 * Переносит ассеты старого прототипа (post-maker/web/assets и web/refs) в библиотеку
 * со статусом archived. Исходные файлы не трогаем, только копируем.
 *
 * Запуск: npm run import:legacy [путь к post-maker]
 * Повторный запуск пропускает уже импортированные файлы.
 */
import fs from "node:fs";
import path from "node:path";
import { createAsset, listAssets } from "../apps/server/src/assets";
import { ROOT } from "../apps/server/src/config";

const src = path.resolve(process.argv[2] ?? path.join(ROOT, "..", "post-maker-canvas", "post-maker"));
const IMG = /\.(png|jpe?g|webp|gif|svg)$/i;

type Rule = { test: RegExp; category: string; tags: string[] };
const RULES: Rule[] = [
  { test: /^(lockup|gp-logo|gp-conf-icon)/, category: "logos", tags: ["лого"] },
  { test: /^gp-frame/, category: "sources", tags: ["рамка"] },
  { test: /^speaker-template/, category: "sources", tags: ["шаблон", "спикер"] },
  { test: /^speaker-ref-sheet/, category: "sources", tags: ["референс", "спикер"] },
  { test: /^speaker-/, category: "backgrounds", tags: ["спикер"] },
  { test: /^bg-/, category: "backgrounds", tags: ["фон"] },
];

function classify(rel: string): Rule {
  const base = path.basename(rel);
  if (rel.includes("liquid-glass-refs")) return { test: /./, category: "3d", tags: ["референс", "жидкое стекло"] };
  if (rel.startsWith("refs" + path.sep) || rel.startsWith("refs/")) return { test: /./, category: "sources", tags: ["референс", "скриншот"] };
  return RULES.find((r) => r.test.test(base)) ?? { test: /./, category: "sources", tags: [] };
}

function walk(dir: string, rel = ""): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (e.isDirectory()) out.push(...walk(dir, r));
    else if (IMG.test(e.name)) out.push(r);
  }
  return out;
}

const roots: [string, string][] = [
  [path.join(src, "web", "assets"), ""],
  [path.join(src, "web", "refs"), "refs"],
];

const existing = new Set((await listAssets()).map((a) => a.source.origin).filter(Boolean));
let added = 0;
let skipped = 0;

for (const [dir, prefix] of roots) {
  if (!fs.existsSync(dir)) {
    console.warn(`Нет папки ${dir}`);
    continue;
  }
  for (const rel of walk(dir)) {
    const origin = path.join(prefix, rel).replace(/\\/g, "/");
    if (existing.has(origin)) {
      skipped++;
      continue;
    }
    const rule = classify(path.join(prefix, rel));
    const file = path.join(dir, rel);
    try {
      const meta = await createAsset({
        buf: fs.readFileSync(file),
        filename: path.basename(rel),
        category: rule.category,
        status: "archived",
        tags: ["старый стиль", ...rule.tags],
        author: "прототип",
        source: { type: "legacy", origin },
        createdAt: fs.statSync(file).mtime.toISOString(),
      });
      console.log(`+ ${meta.id}  (${rule.category})`);
      added++;
    } catch (e) {
      console.warn(`! ${origin}: ${(e as Error).message}`);
    }
  }
}
console.log(`Готово: добавлено ${added}, пропущено ${skipped}. Статус archived: в студию новых постов не попадут.`);
