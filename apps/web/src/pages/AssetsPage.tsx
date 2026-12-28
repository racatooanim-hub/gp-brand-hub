import { MarkerText } from "../components/MarkerText";
import { backgroundFile, type BackgroundTheme } from "@gp/core";
import { Seg as ThemeSeg } from "../components/ui";
import { useAssets } from "../context";
import { AssetImage, assetSize, downloadModel } from "../components/AssetImage";
import { UploadCategory } from "../components/UploadCategory";
import { Like } from "../components/Likes";
import { useRef, useEffect, useMemo, useState } from "react";
import { ASSET_CATEGORIES, colorFamily, type AssetCategory, type AssetMeta, type AssetStatus } from "@gp/core";
import { CLOUD, STATIC, assetUrl, rememberAsset, patchAsset } from "../api";
import { useBrand, useDesigner } from "../context";
import { useToast } from "../toast";
import { processAssetUpload } from "../cloud/imageProcess";
import { useConfirm } from "../confirm";

const FAMILIES: [string, string, string][] = [
  ["neutral", "Нейтральный", "#8A8F8B"],
  ["red", "Красный", "#E5484D"],
  ["orange", "Оранжевый", "#F2994A"],
  ["yellow", "Жёлтый", "#F5C84B"],
  ["green", "Зелёный", "#3BE15A"],
  ["cyan", "Бирюзовый", "#2CC4C4"],
  ["blue", "Синий", "#3B82F6"],
  ["purple", "Фиолетовый", "#8B5CF6"],
  ["pink", "Розовый", "#EC5FA5"],
];

type Tab = "active" | "archived";
const catLabel = (id: string) => ASSET_CATEGORIES.find((c) => c.id === id)?.label ?? id;

export function AssetsPage({ initialCategory }: { initialCategory: string }) {
  const { formats } = useBrand();
  const designer = useDesigner();
  const toast = useToast();
  const { data: assets, error, reload } = useAssets();

  const [tab, setTab] = useState<Tab>("active");
  const [category, setCategory] = useState<string>(ASSET_CATEGORIES.find(c => c.id === initialCategory)?.id ?? "");
  const [q, setQ] = useState("");
  const [format, setFormat] = useState("");
  const [family, setFamily] = useState("");
  const [pending, setPending] = useState<File[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const uploadCat = useRef<AssetCategory>("photos");
  const [busy, setBusy] = useState("");
  const [dragging, setDragging] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  // ── Загрузка: кнопка, перетаскивание, вставка из буфера ──
  async function upload(files: File[], target: AssetCategory) {
    const images = files.filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg)$/i.test(f.name));
    if (!images.length) return toast("Нужны картинки: PNG, JPG, WebP, GIF или SVG", "error");
    setBusy(`Загружаю ${images.length} ${images.length === 1 ? "файл" : "файла"}…`);
    if (CLOUD) {
      // В облаке картинки перекодирует браузер, сервер только сохраняет готовые файлы
      let created = 0;
      for (const f of images) {
        try {
          const { fd } = await processAssetUpload(f, target, formats.items);
          const res = await fetch("/api/assets", { method: "POST", body: fd });
          if (res.ok) created++;
          else toast(`${f.name}: ${(await res.json().catch(() => ({}))).error ?? "не загрузилась"}`, "error");
        } catch {
          toast(`${f.name}: не получилось обработать`, "error");
        }
      }
      if (created) {
        toast(`Загружено: ${created}`);
        setTab("active");
        setCategory(target);
        reload();
      }
      setBusy("");
      return;
    }
    const fd = new FormData();
    for (const f of images) fd.append("files", f);
    fd.append("category", target);
    try {
      const res = await fetch("/api/assets", { method: "POST", body: fd });
      const body = await res.json();
      if (body.created?.length) toast(`Загружено: ${body.created.length}`);
      for (const f of body.failed ?? []) toast(`${f.name}: ${f.error}`, "error");
      if (!res.ok && !body.failed) toast(body.error ?? "Не удалось загрузить", "error");
      if (body.created?.length) { setTab("active"); setCategory(target); reload(); }
    } catch {
      toast("Нет связи с сервером", "error");
    } finally {
      setBusy("");
    }
  }

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (!busy) setPending([...e.dataTransfer!.files]);
    };
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      const stamp = new Date().toLocaleString("ru-RU").replace(/[,:]/g, "").replace(/\s+/g, "-");
      if (!busy) setPending(files.map((f, i) => new File([f], `Вставка-${stamp}-${i + 1}.${f.type.split("/")[1] || "png"}`, { type: f.type })));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      window.removeEventListener("paste", paste);
    };
  }, [busy]);

  // ── Фильтры ──
  const counts = useMemo(() => {
    const c = { active: 0, archived: 0 };
    for (const a of assets ?? []) c[a.status === "archived" ? "archived" : "active"]++;
    return c;
  }, [assets]);

  // Сколько ассетов в каждой категории при текущей вкладке
  const catCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of assets ?? []) {
      if ((tab === "archived") !== (a.status === "archived")) continue;
      m.set(a.category, (m.get(a.category) ?? 0) + 1);
    }
    return m;
  }, [assets, tab]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (assets ?? []).filter((a) => {
      if ((tab === "archived") !== (a.status === "archived")) return false;
      if (category && a.category !== category) return false;
      if (format && a.category !== "3d" && !a.formats.includes(format)) return false;
      if (family && colorFamily(a.dominant) !== family) return false;
      if (needle && !a.name.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [assets, tab, category, q, format, family]);

  const open = assets?.find((a) => a.id === openId) ?? null;

  if (error && !assets) return <div className="page hub-page assets-page"><p className="form-error">{error}</p></div>;

  return (
    <div className="page hub-page assets-page">
      <div className="page-head">
        <div>
          <h1><MarkerText>Ассеты</MarkerText></h1>
          <p className="muted">
            {STATIC
              ? "Библиотека бренда. Свои файлы можно перетащить в окно или вставить из буфера (Ctrl+V): они появятся в студии, но хранятся только в этом браузере."
              : "Перетащите файлы сюда или вставьте из буфера обмена (Ctrl + V)."}
          </p>
        </div>
        <div className="upload-box">
          <button className="btn primary" disabled={!!busy} onClick={() => setPending([])}>{busy || "Загрузить файлы"}</button>
          <input ref={input} type="file" hidden multiple accept="image/*,.svg" onChange={(e) => {
            if (e.target.files?.length) void upload([...e.target.files], uploadCat.current);
            e.target.value = "";
          }} />
          {pending && <UploadCategory onClose={() => setPending(null)} onPick={(target) => {
            setPending(null);
            if (pending.length) void upload(pending, target);
            else {
              uploadCat.current = target;
              input.current?.click();
            }
          }} />}
        </div>
      </div>

      <div className="tabs">
        {([["active", "Актуальные"], ["archived", "Архив"]] as [Tab, string][]).map(([id, label]) => (
          <button key={id} className={`tab ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>
            {label} <span className="count">{counts[id]}</span>
          </button>
        ))}
      </div>

      <div className="cat-filter" role="group" aria-label="Категория">
        <button className={`chip ${category === "" ? "on" : ""}`} onClick={() => setCategory("")}>
          Все <small>{counts[tab]}</small>
        </button>
        {ASSET_CATEGORIES.map((c) => {
          const n = catCounts.get(c.id) ?? 0;
          return (
            <button key={c.id} className={`chip ${category === c.id ? "on" : ""} ${n === 0 && category !== c.id ? "empty" : ""}`} onClick={() => setCategory(category === c.id ? "" : c.id)}>
              {c.label} <small>{n}</small>
            </button>
          );
        })}
      </div>

      <div className="filters">
        <input className="search" placeholder="Поиск по названию" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={format} onChange={(e) => setFormat(e.target.value)}>
          <option value="">Любой формат</option>
          {formats.items.filter((f) => f.width).map((f) => <option key={f.id} value={f.id}>{f.title} {f.width}×{f.height}</option>)}
        </select>
        <div className="family-chips" role="group" aria-label="Цвет">
          {FAMILIES.map(([id, label, color]) => (
            <button key={id} title={label} className={`dot ${family === id ? "on" : ""}`} style={{ background: color }} onClick={() => setFamily(family === id ? "" : id)} />
          ))}
        </div>
      </div>

      {!assets ? (
        <p className="placeholder">Загрузка…</p>
      ) : shown.length === 0 ? (
        <p className="placeholder">
          {assets.length === 0
            ? "Библиотека пуста. Перетащите сюда первые файлы."
            : tab === "active" && !q && !category && !format && !family && counts.archived > 0
              ? `Пока нет актуальных ассетов. Загрузите новые файлы. Старые (${counts.archived}) лежат во вкладке «Архив».`
              : "Ничего не найдено. Сбросьте фильтры."}
        </p>
      ) : (
        <div className="asset-grid">
          {shown.map((a) => (
            <div className="like-wrap" key={a.id}>
              <button className={`asset-card ${a.status}`} onClick={() => setOpenId(a.id)}>
                <div className={`thumb ${a.hasAlpha ? "alpha" : ""}`}>
                  <AssetImage id={a.id} category={a.category} alt={a.name} />
                </div>
                <div className="asset-info">
                  <strong title={a.name}>{a.name}</strong>
                  <span className="muted">{catLabel(a.category)} · {assetSize(a)}</span>
                </div>
              </button>
              <Like kind="asset" id={a.id} />
            </div>
          ))}
        </div>
      )}

      {open && <AssetDrawer key={open.id} asset={open} designer={designer} onClose={() => setOpenId(null)} />}
      {dragging && <div className="drop-overlay"><div>Отпустите файлы, чтобы загрузить</div></div>}
    </div>
  );
}

function AssetDrawer({ asset, designer, onClose }: { asset: AssetMeta; designer: boolean; onClose: () => void }) {
  const { formats } = useBrand();
  const toast = useToast();
  const ask = useConfirm();
  const { reload, setData } = useAssets();
  const [variant,setVariant] = useState<BackgroundTheme | undefined>();
  const alternate = !!asset.nativeTheme && !!variant && variant !== asset.nativeTheme;
  const [replacing, setReplacing] = useState(false);
  const replacement = useRef<HTMLInputElement>(null);

  async function replace(file: File) {
    if (!await ask("Заменить «" + asset.name + "» файлом «" + file.name + "»? Картинка обновится во всех макетах с этим ассетом. Скачанные файлы останутся прежними.")) return;
    setReplacing(true);
    try {
      const fd = CLOUD ? (await processAssetUpload(file, asset.category, formats.items)).fd : new FormData();
      if (!CLOUD) fd.append("files", file);
      fd.set("replaceId", asset.id);
      fd.set("category", asset.category);
      const res = await fetch("/api/assets", { method: "POST", body: fd });
      const result = await res.json();
      const saved = result.created?.[0] as AssetMeta | undefined;
      if (!res.ok || saved?.id !== asset.id) throw new Error(result.error ?? result.failed?.[0]?.error ?? "Не удалось заменить картинку");
      rememberAsset(saved);
      setData(list => list?.map(a => a.id === saved.id ? saved : a) ?? null);
      reload();
      toast("Картинка заменена");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setReplacing(false);
    }
  }
  const [name, setName] = useState(asset.name);
  const [author, setAuthor] = useState(asset.author);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async (patch: Partial<AssetMeta>, message = "Сохранено") => {
    try {
      await patchAsset(asset.id, patch);
      reload();
      toast(message);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const setStatus = (status: AssetStatus, msg: string) => save({ status }, msg);

  async function remove() {
    if (!(await ask(`Удалить «${asset.name}»? Файлы уйдут в library/.trash, при необходимости их можно вернуть вручную.`))) return;
    const res = await fetch(`/api/assets/${asset.id}`, { method: "DELETE" });
    if (res.ok) { reload(); toast("Удалено"); onClose(); } else toast("Не удалось удалить", "error");
  }


  const toggleFormat = (id: string) =>
    save({ formats: asset.formats.includes(id) ? asset.formats.filter((f) => f !== id) : [...asset.formats, id] });

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-label={asset.name}>
        <header>
          <h3>{asset.name}</h3>
          <button className="btn ghost" onClick={onClose}>Закрыть</button>
        </header>
        <div className={`drawer-preview ${asset.hasAlpha ? "alpha" : ""}`}>
          {asset.nativeTheme
            ? <img src={assetUrl(asset.id,backgroundFile(asset.nativeTheme,variant))} alt={asset.name} />
            : <AssetImage id={asset.id} category={asset.category} alt={asset.name} large />}
        </div>
        {asset.nativeTheme && <ThemeSeg value={variant ?? asset.nativeTheme} options={[["dark","Тёмный"],["light","Светлый"]]} onChange={v => setVariant(v)} />}

        <div className="row wrap">
          {asset.status !== "archived" ? (
            <button className="btn" onClick={() => setStatus("archived", "Перенесено в архив")}>В архив</button>
          ) : (
            <button className="btn primary" onClick={() => setStatus("approved", "Возвращено из архива")}>Вернуть из архива</button>
          )}
        </div>

        <label className="field"><span>Название</span>
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== asset.name && save({ name })} />
        </label>
        <label className="field"><span>Категория</span>
          <select value={asset.category} onChange={(e) => save({ category: e.target.value as AssetMeta["category"] })}>
            {ASSET_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Автор</span>
          <input value={author} onChange={(e) => setAuthor(e.target.value)} onBlur={() => author !== asset.author && save({ author })} />
        </label>

        <div className="field"><span>Подходит для форматов</span>
          <div className="chips">
            {formats.items.filter((f) => f.width).map((f) => (
              <button key={f.id} className={`chip ${asset.formats.includes(f.id) ? "on" : ""}`} onClick={() => toggleFormat(f.id)}>{f.title}</button>
            ))}
          </div>
          <small className="muted">Определено автоматически по пропорциям, можно поправить.</small>
        </div>

        <dl className="info">
          {asset.category === "3d" && <><dt>В шаблоне</dt><dd>{assetSize(asset)} · без растяжения</dd></>}
          <dt>Исходник</dt><dd>{asset.width} × {asset.height}, {(asset.bytes / 1024).toFixed(0)} КБ{asset.hasAlpha ? ", с прозрачностью" : ""}</dd>
          <dt>Цвет</dt><dd><i className="dot-inline" style={{ background: asset.dominant }} />{asset.dominant}</dd>
          <dt>Источник</dt><dd>{asset.source.type === "uploaded" ? "Загружен" : asset.source.type === "generated" ? "Сгенерирован" : "Из старого прототипа"}{asset.source.origin ? `: ${asset.source.origin}` : ""}</dd>
          {asset.source.model && <><dt>Модель</dt><dd>{asset.source.model}</dd></>}
          {asset.source.promptId && <><dt>Шаблон промпта</dt><dd>{asset.source.promptId}{asset.source.promptVersion ? ` v${asset.source.promptVersion}` : ""}</dd></>}
          {asset.source.prompt && <><dt>Промпт</dt><dd className="prompt-text">{asset.source.prompt}</dd></>}
          <dt>Добавлен</dt><dd>{new Date(asset.createdAt).toLocaleString("ru-RU")}</dd>
        </dl>

        <div className="row wrap">
          <input ref={replacement} hidden type="file" accept="image/*" onChange={e => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void replace(file);
          }} />
          <button className="btn primary" disabled={replacing} onClick={() => replacement.current?.click()}>{replacing ? "Заменяю…" : "Заменить картинку"}</button>
          <a className="btn" href={assetUrl(asset.id, alternate ? "alternate.svg" : asset.original)} download>Скачать исходник</a>
          {asset.category === "3d"
            ? <button className="btn" onClick={() => downloadModel(asset).catch(e => toast(e.message, "error"))}>Скачать WebP {assetSize(asset)}</button>
            : <a className="btn" href={assetUrl(asset.id, backgroundFile(asset.nativeTheme,variant))} download>Скачать WebP</a>}
          <button className="btn danger" disabled={replacing} onClick={remove}>Удалить</button>
        </div>
      </aside>
    </div>
  );
}
