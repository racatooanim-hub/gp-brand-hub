import { useEffect, useMemo, useRef, useState } from "react";
import { ASSET_CATEGORIES, buildPrompt, layoutClassOf, type GenMode, type GenerationDto } from "@gp/core";
import { assetUrl, fetchAssets, fetchGeneration, fetchPrompts, fetchProviders, startGenerate } from "../api";
import { useBrand } from "../context";
import { useLive } from "../live";
import { AssetPicker } from "../studio/AssetPicker";

interface Props {
  /** Показываем промпты, чей результат попадает в эту категорию */
  category?: string;
  promptId?: string;
  formatIds?: string[];
  subject?: string;
  onClose: () => void;
  /** Если задано, у результатов появляется кнопка «Выбрать» (например, из студии постов) */
  onPick?: (assetId: string) => void;
}

export function GenerateModal(p: Props) {
  const brand = useBrand();
  const { data: promptData } = useLive("prompts", fetchPrompts);
  const { data: prov } = useLive("generations", fetchProviders);
  const { data: assets } = useLive("assets", fetchAssets);

  const prompts = useMemo(() => (promptData?.items ?? []).filter((x) => !p.category || x.purpose === p.category), [promptData, p.category]);
  const [promptId, setPromptId] = useState(p.promptId ?? "");
  const [provider, setProvider] = useState("");
  const [mode, setMode] = useState<GenMode | "">("");
  const [subject, setSubject] = useState(p.subject ?? "");
  const [fmts, setFmts] = useState<string[]>(() => {
    const ok = (p.formatIds ?? []).filter((id) => brand.formats.items.some((f) => f.id === id && f.width));
    return ok.length ? ok.slice(0, 1) : ["square"];
  });
  const [n, setN] = useState(1);
  const [refs, setRefs] = useState<string[]>([]);
  const [pickRef, setPickRef] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [gen, setGen] = useState<GenerationDto | null>(null);

  const prompt = prompts.find((x) => x.id === promptId) ?? prompts[0] ?? null;
  useEffect(() => {
    if (prompt && prompt.id !== promptId) setPromptId(prompt.id);
  }, [prompt, promptId]);

  // Провайдер и режим по умолчанию из настроек, пока пользователь не выбрал сам
  const providers = prov?.providers ?? [];
  const usable = providers.filter((x) => x.id === "demo" || !prompt || prompt.models.includes(x.id));
  const chosen = providers.find((x) => x.id === provider) ?? usable.find((x) => x.available && x.id === prov?.settings.defaultProvider) ?? usable.find((x) => x.available) ?? usable[0];
  const effMode: GenMode = mode || prov?.settings.defaultMode || "draft";

  const formats = brand.formats.items.filter((f) => f.width && f.height);
  const mainFormat = formats.find((f) => f.id === fmts[0]);
  const built = useMemo(
    () =>
      prompt && promptData && mainFormat
        ? buildPrompt({ brand: brand.tokens, core: promptData.core, prompt, subject, layoutClass: layoutClassOf(mainFormat), refsCount: refs.length })
        : null,
    [prompt, promptData, mainFormat, subject, refs.length, brand.tokens],
  );

  const images = n + Math.max(0, fmts.length - 1);
  const price = chosen && prov ? prov.settings.prices[chosen.id]?.[effMode] ?? 0 : 0;
  const u = prov?.usage;

  // Ждём окончания генерации
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!gen || gen.status !== "running") return;
    timer.current = window.setTimeout(async () => {
      try {
        setGen(await fetchGeneration(gen.id));
      } catch {
        /* повторим */
      }
    }, 1500);
    return () => window.clearTimeout(timer.current);
  }, [gen]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && !pickRef && p.onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [pickRef, p.onClose]);

  async function run() {
    if (!prompt || !chosen) return;
    setBusy(true);
    setError("");
    try {
      setGen(await startGenerate({ provider: chosen.id, promptId: prompt.id, subject, formatIds: fmts, mode: effMode, n, refAssetIds: refs }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const results = (assets ?? []).filter((a) => gen?.assetIds.includes(a.id));
  const running = gen?.status === "running";

  function pick(id: string) {
    p.onPick?.(id);
  }

  const toggleFmt = (id: string) => setFmts((l) => (l.includes(id) ? (l.length > 1 ? l.filter((x) => x !== id) : l) : [...l, id]));
  const catTitle = p.category ? ASSET_CATEGORIES.find((c) => c.id === p.category)?.label : null;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !running && p.onClose()}>
      <div className="modal gen" role="dialog" aria-label="Генерация">
        <header>
          <h3>Сгенерировать{catTitle ? `: ${catTitle}` : ""}</h3>
          <button className="btn ghost" onClick={p.onClose}>Закрыть</button>
        </header>

        {!prompt && promptData && <div className="placeholder">Нет подходящих промптов. Добавьте их в разделе «Промпты».</div>}

        {prompt && (
          <>
            <div className="row wrap">
              {!p.promptId && prompts.length > 1 && (
                <label className="field"><span>Промпт</span>
                  <select value={prompt.id} onChange={(e) => setPromptId(e.target.value)}>
                    {prompts.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                  </select>
                </label>
              )}
              <label className="field"><span>Модель</span>
                <select value={chosen?.id ?? ""} onChange={(e) => setProvider(e.target.value)}>
                  {usable.map((x) => <option key={x.id} value={x.id} disabled={!x.available}>{x.label}{x.available ? "" : ` (${x.reason})`}</option>)}
                </select>
              </label>
              <div className="field"><span>Качество</span>
                <div className="chips seg">
                  <button className={`chip ${effMode === "draft" ? "on" : ""}`} onClick={() => setMode("draft")} title="Быстро и дёшево, чтобы проверить идею">Черновик</button>
                  <button className={`chip ${effMode === "final" ? "on" : ""}`} onClick={() => setMode("final")} title="Максимальное качество">Финал</button>
                </div>
              </div>
              <label className="field"><span>Вариантов</span>
                <select value={n} onChange={(e) => setN(Number(e.target.value))}>{[1, 2, 3, 4].map((v) => <option key={v} value={v}>{v}</option>)}</select>
              </label>
            </div>

            <label className="field"><span>Что нарисовать (по-русски или по-английски)</span>
              <textarea rows={3} value={subject} placeholder={prompt.defaultSubject ? `Если пусто: ${prompt.defaultSubject}` : ""} onChange={(e) => setSubject(e.target.value)} />
            </label>

            <div className="field"><span>Форматы: первый основной, остальные адаптируются из него</span>
              <div className="chips">
                {formats.map((f) => (
                  <button key={f.id} className={`chip ${fmts.includes(f.id) ? "on" : ""}`} onClick={() => toggleFmt(f.id)}>
                    {f.title}{fmts[0] === f.id && fmts.length > 1 ? " ★" : ""}<small>{f.width}×{f.height}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="field"><span>Референсы (до 6)</span>
              <div className="row wrap">
                {refs.map((id, i) => (
                  <button key={id} className="ref-thumb" title="Убрать" onClick={() => setRefs((l) => l.filter((x) => x !== id))}>
                    <img src={assetUrl(id)} alt="" /><i>{i + 1}</i>
                  </button>
                ))}
                {refs.length < 6 && chosen?.supportsRefs && <button className="btn ghost" onClick={() => setPickRef(true)}>+ Добавить</button>}
                {chosen && !chosen.supportsRefs && <small className="muted">Эта модель не принимает референсы.</small>}
              </div>
              {refs.length > 0 && <small className="muted">В описании можно писать «картинка 1», «картинка 2».</small>}
            </div>

            <details open={showPrompt} onToggle={(e) => setShowPrompt((e.target as HTMLDetailsElement).open)}>
              <summary>Показать итоговый промпт</summary>
              {built && (
                <div className="prompt-parts">
                  {built.parts.map((x, i) => (
                    <div key={i}><b>{x.label}</b><p>{x.text}</p></div>
                  ))}
                  <small className="muted">Если описание на русском, сервер переведёт его на английский перед отправкой (при наличии ключа OpenAI).</small>
                </div>
              )}
            </details>

            {error && <p className="form-error">{error}</p>}
            {gen?.status === "error" && <p className="form-error">{gen.error}</p>}

            <footer>
              <span className="muted">
                {images} {images === 1 ? "картинка" : images < 5 ? "картинки" : "картинок"}
                {price > 0 ? `, примерно ${(price * images).toFixed(2)} $` : ""}
                {u ? ` · сегодня ${u.today}/${u.dailyLimit}` : ""}
              </span>
              <button className="btn primary" disabled={busy || running || !chosen?.available} onClick={run}>
                {running ? "Генерирую, до минуты…" : busy ? "Запускаю…" : "Сгенерировать"}
              </button>
            </footer>
          </>
        )}

        {gen?.status === "ok" && (
          <div className="gen-results">
            <strong>Готово. Результат добавлен в библиотеку.</strong>
            <div className="picker-grid">
              {results.map((a) => (
                <div key={a.id} className="asset-card static">
                  <div className={`thumb ${a.hasAlpha ? "alpha" : ""}`}><img src={assetUrl(a.id)} alt={a.name} /></div>
                  <div className="asset-info">
                    <strong>{a.name}</strong>
                    <span className="row wrap">
                      {p.onPick && <button className="btn small primary" onClick={() => pick(a.id)}>Выбрать</button>}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      {pickRef && <AssetPicker title="Референс" category={null} formatIds={[]} value={null} onPick={(id) => { if (id) setRefs((l) => (l.includes(id) ? l : [...l, id].slice(0, 6))); setPickRef(false); }} onClose={() => setPickRef(false)} />}
    </div>
  );
}
