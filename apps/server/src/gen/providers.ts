import sharp from "sharp";
import type { GenMode, ProviderInfo } from "@gp/core";

export interface GenRequest {
  prompt: string;
  /** Размеры и пропорции, подобранные под формат */
  openaiSize: "1024x1024" | "1536x1024" | "1024x1536";
  geminiRatio: string;
  mode: GenMode;
  transparent: boolean;
  refs: { buf: Buffer; mime: string }[];
  n: number;
  /** Цвета бренда для демо-провайдера */
  palette: string[];
}

export interface GenResult {
  images: Buffer[];
  model: string;
}

export interface ImageProvider {
  info(): ProviderInfo;
  generate(req: GenRequest): Promise<GenResult>;
}

/** Ошибки провайдеров на понятном языке. */
export class GenError extends Error {}

function explain(provider: string, status: number, body: string): GenError {
  const low = body.toLowerCase();
  if (status === 401 || status === 403) return new GenError(`${provider}: ключ не принят. Проверьте ключ в файле .env и перезапустите сервер.`);
  if (status === 429) return new GenError(`${provider}: слишком много запросов или закончился баланс. Подождите минуту и проверьте счёт у провайдера.`);
  if (low.includes("safety") || low.includes("content_policy") || low.includes("moderation") || low.includes("blocked"))
    return new GenError(`${provider}: запрос отклонён фильтром безопасности. Перефразируйте описание без спорных тем.`);
  if (status >= 500) return new GenError(`${provider}: сервис временно недоступен (${status}). Попробуйте позже.`);
  return new GenError(`${provider}: ошибка ${status}. ${body.slice(0, 200)}`);
}

async function post(provider: string, url: string, init: RequestInit): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(240000) });
  } catch (e) {
    const msg = (e as Error).name === "TimeoutError" ? "не ответил за 4 минуты" : (e as Error).message;
    throw new GenError(`${provider}: не удалось связаться с сервисом (${msg}).`);
  }
  const text = await res.text();
  if (!res.ok) throw explain(provider, res.status, text);
  try {
    return JSON.parse(text);
  } catch {
    throw new GenError(`${provider}: непонятный ответ сервиса.`);
  }
}

// ── OpenAI ────────────────────────────────────────────────────────────────────
const openai: ImageProvider = {
  info() {
    const key = !!process.env.OPENAI_API_KEY;
    return {
      id: "openai",
      label: "OpenAI Images",
      available: key,
      reason: key ? undefined : "Нет OPENAI_API_KEY в .env",
      model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-1",
      supportsRefs: true,
      supportsTransparent: true,
    };
  },
  async generate(req) {
    const key = process.env.OPENAI_API_KEY!;
    const models = [...new Set([process.env.OPENAI_IMAGE_MODEL, "gpt-image-1"].filter(Boolean) as string[])];
    const quality = req.mode === "final" ? "high" : "low";
    let lastErr: unknown;
    for (const model of models) {
      try {
        let data: any;
        if (req.refs.length) {
          const fd = new FormData();
          fd.append("model", model);
          fd.append("prompt", req.prompt);
          fd.append("size", req.openaiSize);
          fd.append("n", String(req.n));
          fd.append("quality", quality);
          if (req.transparent) {
            fd.append("background", "transparent");
            fd.append("output_format", "png");
          }
          req.refs.forEach((r, i) => fd.append("image[]", new Blob([new Uint8Array(r.buf)], { type: r.mime }), `ref${i + 1}.png`));
          data = await post("OpenAI", "https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd });
        } else {
          const body: Record<string, unknown> = { model, prompt: req.prompt, size: req.openaiSize, n: req.n, quality };
          if (req.transparent) {
            body.background = "transparent";
            body.output_format = "png";
          }
          data = await post("OpenAI", "https://api.openai.com/v1/images/generations", {
            method: "POST",
            headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
        }
        const images: Buffer[] = [];
        for (const item of data.data ?? []) {
          if (item.b64_json) images.push(Buffer.from(item.b64_json, "base64"));
          else if (item.url) images.push(Buffer.from(await (await fetch(item.url)).arrayBuffer()));
        }
        if (!images.length) throw new GenError("OpenAI: пустой ответ, картинка не получена.");
        return { images, model };
      } catch (e) {
        lastErr = e;
        // Пробуем запасную модель только если дело в самой модели
        if (!(e instanceof GenError) || !/model/i.test(e.message)) throw e;
      }
    }
    throw lastErr;
  },
};

// ── Google Gemini (Nano Banana) ───────────────────────────────────────────────
const gemini: ImageProvider = {
  info() {
    const key = !!process.env.GEMINI_API_KEY;
    return {
      id: "gemini",
      label: "Google Gemini (Nano Banana)",
      available: key,
      reason: key ? undefined : "Нет GEMINI_API_KEY в .env",
      model: process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image",
      supportsRefs: true,
      supportsTransparent: false,
    };
  },
  async generate(req) {
    const key = process.env.GEMINI_API_KEY!;
    const model = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
    const images: Buffer[] = [];
    for (let i = 0; i < req.n; i++) {
      const parts: unknown[] = [{ text: req.prompt }];
      for (const r of req.refs) parts.push({ inline_data: { mime_type: r.mime, data: r.buf.toString("base64") } });
      const data = await post("Gemini", `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: req.geminiRatio } },
        }),
      });
      const blocked = data.promptFeedback?.blockReason;
      if (blocked) throw new GenError("Gemini: запрос отклонён фильтром безопасности. Перефразируйте описание.");
      const outParts: any[] = data.candidates?.[0]?.content?.parts ?? [];
      const img = outParts.find((p) => p.inlineData?.data || p.inline_data?.data);
      const b64 = img?.inlineData?.data ?? img?.inline_data?.data;
      if (!b64) {
        const said = outParts.map((p) => p.text).filter(Boolean).join(" ").slice(0, 160);
        throw new GenError(`Gemini: картинка не получена${said ? `. Ответ модели: ${said}` : ""}`);
      }
      images.push(Buffer.from(b64, "base64"));
    }
    return { images, model };
  },
};

// ── Демо: без нейросети, для проверки всей цепочки и обучения ────────────────
const demo: ImageProvider = {
  info() {
    return {
      id: "demo",
      label: "Демо (заглушка, без нейросети)",
      available: true,
      model: "demo",
      supportsRefs: false,
      supportsTransparent: true,
    };
  },
  async generate(req) {
    const [w, h] = req.openaiSize.split("x").map(Number);
    const images: Buffer[] = [];
    for (let i = 0; i < req.n; i++) {
      const c = (k: number) => req.palette[(i + k) % req.palette.length] ?? "#04BC04";
      const slabs = [0, 1, 2]
        .map((k) => {
          const cx = w * (0.3 + 0.2 * k) + (i * 17) % 40;
          const cy = h * (0.62 - 0.14 * k);
          const sw = w * 0.42, sh = h * 0.2;
          return `<g transform="translate(${cx} ${cy}) skewX(-18) rotate(-8)"><rect x="${-sw / 2}" y="${-sh / 2}" width="${sw}" height="${sh}" rx="${sh * 0.22}" fill="${c(k)}" fill-opacity="0.75" stroke="#fff" stroke-opacity="0.5" stroke-width="3" filter="url(#g)"/></g>`;
        })
        .join("");
      const bg = req.transparent ? "" : `<rect width="${w}" height="${h}" fill="#272727"/>`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><filter id="g" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="0.5"/><feDropShadow dx="0" dy="0" stdDeviation="${w * 0.02}" flood-color="${c(0)}" flood-opacity="0.7"/></filter></defs>${bg}${slabs}</svg>`;
      images.push(await sharp(Buffer.from(svg)).png().toBuffer());
    }
    return { images, model: "demo" };
  },
};

export const PROVIDERS: Record<string, ImageProvider> = { openai, gemini, demo };
