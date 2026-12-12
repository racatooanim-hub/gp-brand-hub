import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { buildPrompt, type GenMode, type GenUsage, type GenerationDto } from "@gp/core";
import { createAsset, getAsset, readFormats } from "../assets";
import { logChange } from "../changelog";
import { DIRS } from "../config";
import { generations } from "../db";
import { emit } from "../events";
import { removeBackground } from "./bgremove";
import { GenError, PROVIDERS, type GenRequest } from "./providers";
import { getPrompt, readBrand, readCore, readSettings } from "./store";

export interface GenerateInput {
  provider: string;
  promptId: string;
  subject: string;
  /** Первый формат основной, остальные получаются адаптацией сцены */
  formatIds: string[];
  mode: GenMode;
  /** Сколько вариантов основного формата */
  n: number;
  refAssetIds: string[];
  author: string;
  translate: boolean;
}

const GEMINI_RATIOS: [string, number][] = [["1:1", 1], ["2:3", 2 / 3], ["3:2", 1.5], ["3:4", 0.75], ["4:3", 4 / 3], ["4:5", 0.8], ["5:4", 1.25], ["9:16", 9 / 16], ["16:9", 16 / 9], ["21:9", 21 / 9]];

export function aspectFor(w: number, h: number) {
  const r = w / h;
  const openaiSize = r > 1.15 ? "1536x1024" : r < 0.87 ? "1024x1536" : "1024x1024";
  const geminiRatio = GEMINI_RATIOS.reduce((best, c) => (Math.abs(Math.log(c[1] / r)) < Math.abs(Math.log(best[1] / r)) ? c : best))[0];
  return { openaiSize, geminiRatio, ratio: r } as const;
}

const dayStart = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
};
const monthStart = () => {
  const d = new Date();
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
};

export async function usage(): Promise<GenUsage> {
  const s = await readSettings();
  const day = generations.usageSince(dayStart());
  const month = generations.usageSince(monthStart());
  return { today: day.images, month: month.images, spentToday: day.spent, spentMonth: month.spent, dailyLimit: s.dailyLimit, monthlyBudgetUsd: s.monthlyBudgetUsd };
}

async function toEnglish(text: string): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key || !/[А-Яа-яЁё]/.test(text)) return text;
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: process.env.OPENAI_TEXT_MODEL || "gpt-4o-mini",
        response_format: { type: "json_object" },
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              'You translate a brief for an image model into English. Output only JSON: {"subject":"..."}. Keep every instruction (what to draw, pose, colors, materials, camera, what NOT to do). Keep «картинка N» as "image N". Keep brand and game names as is. Do not add props or change colors. Keep 1-6 sentences.',
          },
          { role: "user", content: text },
        ],
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return text;
    const j: any = await res.json();
    const s = JSON.parse(j.choices?.[0]?.message?.content ?? "{}").subject;
    return typeof s === "string" && s.trim() ? s.trim() : text;
  } catch {
    return text;
  }
}

async function loadRef(assetId: string): Promise<{ buf: Buffer; mime: string }> {
  const file = path.join(DIRS.assets, assetId, "image.webp");
  const buf = await sharp(await fs.promises.readFile(file)).resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  return { buf, mime: "image/png" };
}

/** Обрезка по центру до пропорций формата, чтобы ассет подходил формату без ручной подгонки. */
async function cropTo(buf: Buffer, ratio: number): Promise<Buffer> {
  const m = await sharp(buf).metadata();
  const w = m.width ?? 1, h = m.height ?? 1;
  if (Math.abs(w / h / ratio - 1) < 0.02) return buf;
  let cw = w, ch = h;
  if (w / h > ratio) cw = Math.round(h * ratio);
  else ch = Math.round(w / ratio);
  return sharp(buf).extract({ left: Math.floor((w - cw) / 2), top: Math.floor((h - ch) / 2), width: cw, height: ch }).png().toBuffer();
}

export interface StartResult {
  generation: GenerationDto;
}

/** Проверяет лимиты, пишет запись в журнал и запускает генерацию в фоне. */
export async function startGeneration(input: GenerateInput): Promise<StartResult> {
  const provider = PROVIDERS[input.provider];
  if (!provider) throw new GenError("Неизвестный провайдер генерации");
  const info = provider.info();
  if (!info.available) throw new GenError(`${info.label}: ${info.reason ?? "недоступен"}. Выберите другого провайдера или добавьте ключ.`);
  const prompt = await getPrompt(input.promptId);
  if (!prompt) throw new GenError("Промпт не найден");
  const formats = await readFormats();
  const picked = input.formatIds.map((id) => formats.find((f) => f.id === id)).filter((f): f is NonNullable<typeof f> => !!f && !!f.width && !!f.height);
  if (!picked.length) throw new GenError("Выберите хотя бы один формат");
  const n = Math.max(1, Math.min(4, Math.round(input.n) || 1));
  if (input.refAssetIds.length > 6) throw new GenError("Референсов не больше шести");

  const settings = await readSettings();
  const images = n + picked.length - 1;
  const price = settings.prices[input.provider]?.[input.mode] ?? 0;
  const u = await usage();
  if (u.today + images > settings.dailyLimit) throw new GenError(`Дневной лимит генераций: ${settings.dailyLimit}, сегодня уже ${u.today}. Лимит меняет дизайнер в настройках.`);
  if (settings.monthlyBudgetUsd > 0 && u.spentMonth + price * images > settings.monthlyBudgetUsd)
    throw new GenError(`Месячный бюджет на генерации исчерпан: ${u.spentMonth.toFixed(2)} из ${settings.monthlyBudgetUsd} USD.`);

  const [brand, core] = await Promise.all([readBrand(), readCore()]);
  const subjectEn = input.translate ? await toEnglish(input.subject) : input.subject;
  const layoutOf = (f: (typeof picked)[number]) => f.layoutClass ?? "square";
  const main = picked[0];
  const built = buildPrompt({ brand, core, prompt, subject: subjectEn, layoutClass: layoutOf(main), refsCount: input.refAssetIds.length });

  const row = generations.create({
    author: input.author,
    provider: input.provider,
    model: info.model,
    promptId: prompt.id,
    promptVersion: prompt.version,
    mode: input.mode,
    subject: input.subject,
    formatIds: picked.map((f) => f.id),
    prompt: built.text,
    refs: input.refAssetIds,
  });
  emit("generations");
  void run(row, input, provider, prompt, core, brand, subjectEn, picked, n, price).catch(() => {});
  return { generation: row };
}

async function run(
  row: GenerationDto,
  input: GenerateInput,
  provider: (typeof PROVIDERS)[string],
  prompt: NonNullable<Awaited<ReturnType<typeof getPrompt>>>,
  core: Awaited<ReturnType<typeof readCore>>,
  brand: Awaited<ReturnType<typeof readBrand>>,
  subjectEn: string,
  picked: Awaited<ReturnType<typeof readFormats>>,
  n: number,
  price: number,
) {
  const info = provider.info();
  const assetIds: string[] = [];
  let model = info.model;
  let made = 0;
  try {
    const refs = await Promise.all(input.refAssetIds.map(loadRef));
    const palette = [brand.colors.primary, brand.colors.product.backend, brand.colors.product.distribution, brand.colors.product.whiteLabel];
    const keyOut = prompt.transparent && !info.supportsTransparent;
    const keyNote = keyOut ? "\n\nRender the object on a solid flat pure magenta #FF00FF background, with no shadow, no floor and no gradient." : "";

    let firstImage: Buffer | null = null;
    for (let fi = 0; fi < picked.length; fi++) {
      const f = picked[fi];
      const { openaiSize, geminiRatio, ratio } = aspectFor(f.width!, f.height!);
      const adapt = fi > 0;
      const text =
        buildPrompt({ brand, core, prompt, subject: subjectEn, layoutClass: f.layoutClass ?? "square", refsCount: refs.length + (adapt ? 1 : 0), adapt }).text + keyNote;
      const req: GenRequest = {
        prompt: text,
        openaiSize,
        geminiRatio,
        mode: input.mode,
        transparent: !!prompt.transparent,
        refs: adapt && firstImage ? [{ buf: firstImage, mime: "image/png" }, ...refs] : refs,
        n: adapt ? 1 : n,
        palette,
      };
      const res = await provider.generate(req);
      model = res.model;
      let k = 0;
      for (const img of res.images) {
        let buf = img;
        if (keyOut) buf = await removeBackground(buf);
        const cropped = await cropTo(buf, ratio);
        if (fi === 0 && k === 0) firstImage = await sharp(img).png().toBuffer();
        const label = `${prompt.title}: ${(input.subject || prompt.defaultSubject || "").slice(0, 40)}`.trim();
        const meta = await createAsset({
          buf: cropped,
          filename: `${prompt.id}-${f.id}.png`,
          category: prompt.purpose,
          status: "approved",
          name: res.images.length > 1 ? `${label} (${f.title}, вариант ${k + 1})` : `${label} (${f.title})`,
          tags: ["generated", prompt.id, ...(info.id === "demo" ? ["demo"] : [])],
          author: input.author,
          source: {
            type: "generated",
            prompt: req.prompt,
            model: res.model,
            origin: `${info.id}${adapt ? ", адаптация сцены" : ""}${cropped !== buf ? ", обрезка по формату" : ""}`,
            promptId: prompt.id,
            promptVersion: prompt.version,
            generationId: row.id,
          },
        });
        assetIds.push(meta.id);
        k++;
        made++;
      }
    }
    generations.finish(row.id, { status: "ok", costUsd: price * made, assetIds, model });
    await logChange("generation", `Сгенерировано ${made} шт. по промпту «${prompt.title}» v${prompt.version} (${info.label}), в библиотеке`);
  } catch (e) {
    const msg = e instanceof GenError ? e.message : `Не удалось сгенерировать: ${(e as Error).message}`;
    generations.finish(row.id, { status: "error", error: msg, costUsd: price * made, assetIds, model });
  } finally {
    emit("generations");
  }
}

/** Кнопка «Убрать фон» в библиотеке: создаёт новый ассет, исходный не трогает. */
export async function removeBgFromAsset(id: string, author = ""): Promise<string> {
  const meta = await getAsset(id);
  if (!meta) throw new GenError("Ассет не найден");
  const src = await fs.promises.readFile(path.join(DIRS.assets, id, "image.webp"));
  const png = await sharp(src).png().toBuffer();
  const out = await removeBackground(png);
  const created = await createAsset({
    buf: out,
    filename: `${id}-nobg.png`,
    category: meta.category,
    status: "approved",
    name: `${meta.name} (без фона)`,
    tags: [...meta.tags, "no-bg"],
    author,
    source: { type: "uploaded", origin: `убран фон у «${meta.name}»` },
  });
  return created.id;
}
