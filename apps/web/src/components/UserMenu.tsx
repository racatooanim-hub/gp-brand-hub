import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CLOUD, changeMyPassword, sessionLogout } from "../api";
import { DEV_USERS, devUser, setDevUser } from "../devUser";
import { useProfiles } from "../profiles";
import { useToast } from "../toast";
import { Avatar } from "./Avatar";
import { avatarFromFile } from "./avatarImage";

export function UserBlock() {
  const { me } = useProfiles();
  const [open, setOpen] = useState(false);
  if (!me) return null;
  return (
    <>
      <div className="user-block">
        <button type="button" className="user-open" onClick={() => setOpen(true)} title="Профиль" aria-haspopup="dialog">
          <Avatar login={me.login} size={36} />
          <span className="user-name"><strong>{me.name}</strong><small>Профиль</small></span>
        </button>
        {CLOUD && <button type="button" className="link-btn" onClick={() => void sessionLogout().then(() => window.location.reload())}>Выйти</button>}
      </div>
      {open && <ProfileDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function ProfileDialog({ onClose }: { onClose: () => void }) {
  const { me, update } = useProfiles();
  const toast = useToast();
  const [name, setName] = useState(me?.name ?? "");
  const [avatar, setAvatar] = useState<string | null>(me?.avatar ?? null);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  if (!me) return null;

  async function pick(f: File | undefined) {
    if (!f) return;
    try {
      setAvatar(await avatarFromFile(f));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function save() {
    setBusy(true);
    try {
      const patch: { name?: string; avatar?: string | null } = {};
      if (name.trim() !== me!.name) patch.name = name.trim();
      if (avatar !== me!.avatar) patch.avatar = avatar;
      if (Object.keys(patch).length) await update(patch);
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  }

  return createPortal(
    <div className="modal-backdrop" onClick={onClose} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal profile-dialog" role="dialog" aria-modal="true" aria-label="Профиль" onClick={(e) => e.stopPropagation()}>
        <header><h3>Профиль</h3></header>
        <div className="profile-main">
          <Avatar login={me.login} size={72} override={{ name: name.trim() || me.login, avatar }} />
          <div className="profile-actions">
            <input ref={file} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>{avatar ? "Заменить" : "Загрузить аватарку"}</button>
            {avatar && <button type="button" className="btn ghost" disabled={busy} onClick={() => setAvatar(null)}>Удалить</button>}
            <small className="muted">Картинка станет квадратом 256x256</small>
          </div>
        </div>
        <label className="field">
          <span className="label">Имя</span>
          <input value={name} maxLength={40} placeholder={me.login} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
        <small className="muted">Логин: {me.login}{me.title ? ` · ${me.title}` : ""}</small>
        {CLOUD && !me.admin && <button type="button" className="btn" style={{ alignSelf: "flex-start" }} onClick={() => setPassword(true)}>Сменить пароль</button>}
        {password && <PasswordDialog onClose={() => setPassword(false)} />}
        {import.meta.env.DEV && !CLOUD && (
          <div className="dev-as">
            <span className="label">Войти как (только для разработки)</span>
            <div className="chips">
              {DEV_USERS.map((u) => (
                <button key={u} type="button" className={u === devUser() ? "chip on" : "chip"} onClick={() => setDevUser(u)}>{u}</button>
              ))}
            </div>
          </div>
        )}
        <footer>
          <button type="button" className="btn ghost" onClick={onClose}>Отмена</button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>Сохранить</button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const problem = next && next.length < 8 ? "Новый пароль не короче 8 символов" : again && again !== next ? "Пароли не совпадают" : "";
  const ready = !!current && next.length >= 8 && next === again;

  async function save() {
    setBusy(true);
    try {
      await changeMyPassword(current, next);
      toast("Пароль изменён", "ok");
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  }

  return createPortal(
    <div className="modal-backdrop" onClick={(e) => { e.stopPropagation(); if (!busy) onClose(); }} onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}>
      <form className="modal profile-dialog" role="dialog" aria-modal="true" aria-label="Сменить пароль" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void save(); }}>
        <header><h3>Сменить пароль</h3></header>
        <label className="field"><span className="label">Текущий пароль</span>
          <input type="password" autoComplete="current-password" value={current} autoFocus onChange={(e) => setCurrent(e.target.value)} /></label>
        <label className="field"><span className="label">Новый пароль</span>
          <input type="password" autoComplete="new-password" value={next} maxLength={128} onChange={(e) => setNext(e.target.value)} /></label>
        <label className="field"><span className="label">Повторите новый пароль</span>
          <input type="password" autoComplete="new-password" value={again} maxLength={128} onChange={(e) => setAgain(e.target.value)} /></label>
        {problem && <small role="alert" style={{ color: "var(--c-danger)" }}>{problem}</small>}
        <footer>
          <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>Отмена</button>
          <button type="submit" className="btn primary" disabled={busy || !ready}>Сменить пароль</button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}
