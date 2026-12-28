import { ReleaseNotice } from "./cloud/ReleaseNotice";
import { PipelinePage } from "./pages/PipelinePage";
import { useEffect, useState } from "react";
import type { PipelineTask } from "@gp/core";
import { CLOUD, STATIC, api, assetUrl, brandFileUrl, fetchAssets, fetchBrand } from "./api";
import { UserBlock } from "./components/UserMenu";
import { useMe } from "./profiles";
import { resetStatic } from "./static/mock";
import { logout } from "./static/session";
import { useConfirm } from "./confirm";
import { AssetsCtx, BrandCtx, DesignerCtx } from "./context";
import { Icon } from "./components/Icon";
import { useConnected, useLive } from "./live";
import { setDecorKit } from "./studio/browser";
import { useBrandTheme, useTheme } from "./theme";
import { AssetsPage } from "./pages/AssetsPage";
import { BrandPage } from "./pages/BrandPage";
import { PromptsPage } from "./pages/PromptsPage";
import { StudioPage } from "./pages/StudioPage";
import { TemplatesPage } from "./pages/TemplatesPage";
import { UsersPage } from "./pages/UsersPage";

const NAV = [
  { id: "brand", label: "Бренд" },
  ...(!STATIC ? [{ id: "pipeline", label: "Задачи" }] : []),
  { id: "assets", label: "Ассеты" },
  { id: "prompts", label: "Промпты" },
  { id: "studio", label: "Студия постов" },
  { id: "templates", label: "Шаблоны" },
] as const;

function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, "").split("/");
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => setParts(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return { route: parts[0] || "brand", sub: parts[1] || "" };
}

function TaskCounts() {
  const { data } = useLive("pipeline", () => api<PipelineTask[]>("/api/pipeline"));
  const count = (stage: PipelineTask["stage"]) => data?.filter((t) => t.stage === stage).length ?? 0;
  const todo = count("new"), doing = count("ready");
  return (
    <em className="nav-counts">
      {todo > 0 && <b className="todo" title={"Нужно сделать: " + todo}>{todo}</b>}
      {doing > 0 && <b className="doing" title={"В работе: " + doing}>{doing}</b>}
    </em>
  );
}

export function App() {
  const { route, sub } = useRoute();
  const connected = useConnected();
  const ask = useConfirm();
  const me = useMe();
  const nav = me?.admin && !STATIC ? [...NAV, { id: "users", label: "Пользователи" }] : NAV;
  const { data: brand, error } = useLive("brand", fetchBrand);
  const [designer, setDesigner] = useState(() => localStorage.getItem("gp-designer") === "1");
  const [theme, setTheme] = useTheme();
  const library = useLive("assets", fetchAssets);
  useEffect(() => {
    if (route !== "assets" || !library.data) return;
    for (const a of library.data.filter(a => a.status !== "archived").slice(0, 8)) {
      const img = new Image();
      img.src = assetUrl(a.id);
    }
  }, [route, library.data]);
  useBrandTheme(brand?.tokens);

  useEffect(() => {
    if (library.data || library.error) setDecorKit(brand?.decor?.items ?? []);
  }, [brand?.decor, library.data, library.error]);

  useEffect(() => {
    localStorage.setItem("gp-designer", designer ? "1" : "0");
  }, [designer]);

  const logoFile = brand?.logos.items.find((l) => l.id === "primary")?.file ?? brand?.logos.items.find((l) => l.file)?.file;

  if (error && !brand) {
    return (
      <div className="boot">
        <h1>Не удалось загрузить бренд</h1>
        <p>{error}</p>
      </div>
    );
  }
  if (!brand) return <div className="boot">Загрузка…</div>;

  return (
    <AssetsCtx.Provider value={library}><BrandCtx.Provider value={brand}>
      <DesignerCtx.Provider value={designer}>
        <div className="shell">
          {!(route === "studio" && sub) && <ReleaseNotice newTab={route !== "studio"} />}
          <aside className="side">
            <div className="logo">
              {logoFile && <img className="logo-mark" src={brandFileUrl(logoFile)} alt="GamePush" />}
              <span>Brand Hub</span>
            </div>
            <nav>
              {nav.map((n) => (
                <a key={n.id} title={n.label} aria-current={route === n.id ? "page" : undefined} href={`#/${n.id}`} className={`nav-item ${route === n.id ? "active" : ""}`}>
                  <Icon name={n.id} /><span>{n.label}</span>
                  {n.id === "pipeline" && <TaskCounts />}
                </a>
              ))}
            </nav>
            <div className="side-foot">
              <label className="switch" title="Режим дизайнера">
                <input type="checkbox" checked={designer} onChange={(e) => setDesigner(e.target.checked)} />
                <span>Режим дизайнера</span>
              </label>
              {!STATIC && <UserBlock />}
              <div className="theme-seg" role="radiogroup" aria-label="Тема интерфейса">
                <button role="radio" aria-checked={theme === "dark"} className={theme === "dark" ? "on" : ""} onClick={() => setTheme("dark")}>Тёмная</button>
                <button role="radio" aria-checked={theme === "light"} className={theme === "light" ? "on" : ""} onClick={() => setTheme("light")}>Светлая</button>
              </div>
              {CLOUD ? (
                <div className="conn on" title="Данные хранятся на сервере Cloudflare и общие для всей команды.">
                  <i /> Облако
                </div>
              ) : STATIC ? (
                <div className="conn on static" title="Сервера нет: правки сохраняются только в этом браузере и пропадут, когда выйдет новая версия хаба.">
                  <i /> Веб-версия
                  <button className="link-btn" onClick={async () => (await ask("Стереть все свои правки в этом браузере и вернуть данные бренда как в сборке?")) && resetStatic()}>Сбросить</button>
                  <button className="link-btn" onClick={() => void logout()}>Выйти</button>
                </div>
              ) : (
                <div className={`conn ${connected ? "on" : ""}`}>
                  <i /> {connected ? "На связи" : "Нет связи с сервером"}
                </div>
              )}
              <div className="muted ver">Токены {brand.tokens.version}</div>
            </div>
          </aside>
          <main key={route} className={`main ${(route === "studio" || route === "templates") && sub && sub !== "formats" ? "full" : ""}`}>
            {route === "pipeline" && !STATIC ? <PipelinePage /> : route === "assets" ? <AssetsPage key={sub} initialCategory={sub} /> : route === "studio" ? <StudioPage draftId={sub || undefined} /> : route === "prompts" ? <PromptsPage /> : route === "templates" ? <TemplatesPage sub={sub} /> : route === "users" && !STATIC ? <UsersPage /> : <BrandPage />}
          </main>
        </div>
      </DesignerCtx.Provider>
    </BrandCtx.Provider></AssetsCtx.Provider>
  );
}
