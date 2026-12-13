import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const api = `http://127.0.0.1:${process.env.API_PORT || 8787}`;

// mode "static": веб-версия без сервера (npm run build:static), открывается из любой папки, например на хостинге GamePush
// mode "cloud": сборка под Cloudflare Workers (npm run build:cloud): та же статика, данные в D1/R2 через воркер
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === "static" ? "./" : "/",
  // Веб-версия собирается вне apps/web: иначе дев-сервер начнёт следить за тысячами её файлов
  build: { outDir: mode === "static" ? "../../build/web-static" : mode === "cloud" ? "../../build/cloud" : "dist", emptyOutDir: true },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    watch: { ignored: ["**/dist-static/**", "**/build/**"] },
    proxy: { "/api": api, "/files": api },
  },
}));
