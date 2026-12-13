// Экран входа для облачной версии: сессия по cookie, 401 в любом запросе выкидывает сюда.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { checkSession, sessionLogin } from "../api";

export function CloudGate({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<string | null | undefined>(undefined);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    void checkSession().then((m) => setMe(m?.login ?? null));
    const kick = () => setMe(null);
    window.addEventListener("gpbh:unauthorized", kick);
    return () => window.removeEventListener("gpbh:unauthorized", kick);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await sessionLogin(name, password);
      setMe(r.login);
    } catch (ex) {
      setErr((ex as Error).message);
      setBusy(false);
    }
  }

  if (me) return <>{children}</>;
  if (me === undefined) return <div className="boot">Открываю хаб…</div>;
  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={(e) => void submit(e)}>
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
        {err && (
          <p className="form-error" role="alert">
            {err}
          </p>
        )}
        <button className="btn primary" disabled={busy || !name || !password}>
          {busy ? "Проверяю…" : "Войти"}
        </button>
      </form>
    </div>
  );
}
