// Первым: в веб-версии (без сервера) подменяет fetch и EventSource до того, как приложение что-то запросит
import { STATIC } from "./static/mock";
import "./devUser";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LikesProvider } from "./components/Likes";
import { App } from "./App";
import { LiveProvider } from "./live";
import { ProfilesProvider } from "./profiles";
import { ToastProvider } from "./toast";
import { ConfirmProvider } from "./confirm";
import { StaticGate } from "./static/Login";
import { CloudGate } from "./cloud/Gate";
import { CLOUD } from "./api";
import "./styles.css";
import "./hub.css";
import "./studio-contrast.css";
import "./sections.css";

// Новое оформление студии включено всегда; ?contrast=off возвращает прежнее до ?contrast=c
const contrast = new URLSearchParams(location.search).get("contrast") ?? localStorage.getItem("gp.contrast") ?? "c";
if (contrast === "off") localStorage.setItem("gp.contrast", "off");
else {
  document.documentElement.dataset.contrast = "c";
  localStorage.removeItem("gp.contrast");
}

const app = (
  <LiveProvider>
    <ToastProvider>
      <ConfirmProvider>
        <ProfilesProvider><LikesProvider><App /></LikesProvider></ProfilesProvider>
      </ConfirmProvider>
    </ToastProvider>
  </LiveProvider>
);

createRoot(document.getElementById("root")!).render(<StrictMode>{STATIC ? <StaticGate>{app}</StaticGate> : CLOUD ? <CloudGate>{app}</CloudGate> : app}</StrictMode>);
