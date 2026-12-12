import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { hasSession, login, resumeSession } from "./session";

/** Веб-версия: до входа хаб не грузит данные. Без пароля зашифрованные файлы не прочитать. */
export function StaticGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"resume" | "login" | "open">(() => (hasSession() ? "resume" : "login"));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (state !== "resume") return;
    resumeSession()
      .then(() => setState("open"))
      .catch((e: Error) => {
        setError(e.message);
        setState("login");
      });
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(name, password);
      setState("open");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (state === "open") return <>{children}</>;
  if (state === "resume") return <div className="boot">Открываю хаб…</div>;
  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <div className="login-kicker">GamePush</div>
        <h1>Brand Hub</h1>
        <p className="login-note">Вход для команды</p>
        <label className="field">
          <span>Логин</span>
          <input autoFocus autoComplete="username" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="field">
          <span>Пароль</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy || !name || !password}>{busy ? "Проверяю…" : "Войти"}</button>
      </form>
    </div>
  );
}
