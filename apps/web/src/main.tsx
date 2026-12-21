// Первым: в веб-версии (без сервера) подменяет fetch и EventSource до того, как приложение что-то запросит
import { STATIC } from "./static/mock";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LikesProvider } from "./components/Likes";
import { App } from "./App";
import { LiveProvider } from "./live";
import { ToastProvider } from "./toast";
import { ConfirmProvider } from "./confirm";
import { StaticGate } from "./static/Login";
import { CloudGate } from "./cloud/Gate";
import { CLOUD } from "./api";
import "./styles.css";
import "./hub.css";

const app = (
  <LiveProvider>
    <ToastProvider>
      <ConfirmProvider>
        <LikesProvider><App /></LikesProvider>
      </ConfirmProvider>
    </ToastProvider>
  </LiveProvider>
);

createRoot(document.getElementById("root")!).render(<StrictMode>{STATIC ? <StaticGate>{app}</StaticGate> : CLOUD ? <CloudGate>{app}</CloudGate> : app}</StrictMode>);
