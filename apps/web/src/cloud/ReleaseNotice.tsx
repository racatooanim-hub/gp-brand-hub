import { useState } from "react";
import { useRelease } from "../live";
import type { SaveState } from "../studio/draftWriter";

export function ReleaseNotice({status = "saved", retry, newTab = false, busy = false}: {
  status?: SaveState;
  retry?: () => void;
  newTab?: boolean;
  busy?: boolean;
}) {
  const update = useRelease();
  const [later,setLater] = useState("");
  if (!update || update === later) return null;
  const waiting = status === "saving" || busy;
  return (
    <aside className="release-notice" aria-label="Обновление Бренд-хаба">
      <div role="status">
        <strong>Доступна новая версия</strong>
        <div>{status === "error" ? "Не удалось сохранить пост. Обновление приостановлено." :
          status === "saving" ? "Сохраняю изменения…" : busy ? "Завершите работу с макетом." :
          newTab ? "Текущая вкладка останется открытой." : "Обновите страницу, чтобы увидеть изменения."}</div>
      </div>
      <div className="row">
        {newTab ? <a className="btn primary" href={location.href} target="_blank" rel="noopener">Открыть в новой вкладке</a> :
          status === "error" ? <button className="btn primary" onClick={retry}>Повторить сохранение</button> :
          <button className="btn primary" disabled={waiting} onClick={() => location.reload()}>Обновить</button>}
        <button className="btn ghost" onClick={() => setLater(update)}>Позже</button>
      </div>
    </aside>
  );
}
