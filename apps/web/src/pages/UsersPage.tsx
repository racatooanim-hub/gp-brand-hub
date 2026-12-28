import { MarkerText } from "../components/MarkerText";
import { useMemo, useState, type FormEvent } from "react";
import { createUser, fetchDrafts, fetchUsers, deleteUser, updateUser, type HubUser } from "../api";
import { Avatar } from "../components/Avatar";
import { useLive } from "../live";
import { useMe } from "../profiles";
import { useToast } from "../toast";
import "./pipeline.css";
import "./users.css";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

export function generatePassword(length = 12): string {
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < limit && out.length < length) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

const dateOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }) : "");
const STATUS = { owner: "Владелец", secret: "Из секрета", active: "Активен", off: "Отключён" } as const;
const statusOf = (u: HubUser): keyof typeof STATUS => (u.source === "owner" ? "owner" : u.source === "secret" ? "secret" : u.disabled ? "off" : "active");

type Dialog =
  | { kind: "create" }
  | { kind: "edit"; user: HubUser }
  | { kind: "reset"; user: HubUser }
  | { kind: "delete"; user: HubUser }
  | { kind: "handoff"; login: string; password: string };

function Modal({ label, onClose, busy, wide, children }: { label: string; onClose: () => void; busy?: boolean; wide?: boolean; children: React.ReactNode }) {
  return (
    <dialog className={`pipeline-picker users-dialog${wide ? " wide" : ""}`} aria-label={label} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }} ref={(el) => { if (el && !el.open) el.showModal(); }}>
      {children}
    </dialog>
  );
}

function PasswordField({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="users-field">
      <label htmlFor="user-password">Пароль</label>
      <div className="users-pass">
        <input id="user-password" type={shown ? "text" : "password"} value={value} autoComplete="new-password" spellCheck={false} maxLength={128} disabled={disabled}
          placeholder="Не короче 8 символов" onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="btn" disabled={disabled} onClick={() => setShown((s) => !s)}>{shown ? "Скрыть" : "Показать"}</button>
        <button type="button" className="btn" disabled={disabled} onClick={() => { onChange(generatePassword()); setShown(true); }}>Сгенерировать</button>
      </div>
      <small>Пароль будет показан один раз, после сохранения. Потом его можно только сбросить.</small>
    </div>
  );
}

function UserForm({ user, onClose, onDone }: { user?: HubUser; onClose: () => void; onDone: (d?: Dialog) => void }) {
  const toast = useToast();
  const [login, setLogin] = useState(user?.login ?? "");
  const [name, setName] = useState(user?.name ?? "");
  const [title, setTitle] = useState(user?.title ?? "");
  const [note, setNote] = useState(user?.note ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const loginOk = /^[a-z0-9._-]{2,32}$/.test(login);
  const ready = user ? true : loginOk && password.length >= 8;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try {
      if (user) await updateUser(user.login, { name, title, note });
      else await createUser({ login, name, title, note, password });
      toast(user ? "Изменения сохранены" : "Пользователь создан");
      onDone(user ? undefined : { kind: "handoff", login, password });
    } catch (err) {
      toast((err as Error).message, "error");
      setBusy(false);
    }
  }

  return (
    <Modal label={user ? "Изменить пользователя" : "Добавить пользователя"} onClose={onClose} busy={busy}>
      <form className="users-form" onSubmit={(e) => void submit(e)}>
        <h2>{user ? "Изменить пользователя" : "Добавить пользователя"}</h2>
        <div className="users-field">
          <label htmlFor="user-login">Логин</label>
          <input id="user-login" value={login} readOnly={!!user} disabled={busy} autoFocus={!user} maxLength={32} autoComplete="off" spellCheck={false}
            placeholder="anna.petrova" onChange={(e) => setLogin(e.target.value.toLowerCase())} />
          {!user && <small className={login && !loginOk ? "bad" : ""}>2-32 символа: a-z, 0-9, точка, дефис, подчёркивание</small>}
        </div>
        <div className="users-field">
          <label htmlFor="user-name">Имя</label>
          <input id="user-name" value={name} maxLength={40} disabled={busy} autoFocus={!!user} placeholder="Как показывать в хабе" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="users-field">
          <label htmlFor="user-title">Должность</label>
          <input id="user-title" value={title} maxLength={60} disabled={busy} placeholder="Например, дизайнер" onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="users-field">
          <label htmlFor="user-note">Заметка администратора</label>
          <textarea id="user-note" rows={3} maxLength={200} disabled={busy} value={note} placeholder="Видна только вам" onChange={(e) => setNote(e.target.value)} />
        </div>
        {!user && <PasswordField value={password} onChange={setPassword} disabled={busy} />}
        <footer>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Отмена</button>
          <button type="submit" className="btn primary" disabled={busy || !ready}>{user ? "Сохранить" : "Создать"}</button>
        </footer>
      </form>
    </Modal>
  );
}

function ResetForm({ user, onClose, onDone }: { user: HubUser; onClose: () => void; onDone: (d: Dialog) => void }) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8 || busy) return;
    setBusy(true);
    try {
      await updateUser(user.login, { password });
      toast("Пароль сброшен");
      onDone({ kind: "handoff", login: user.login, password });
    } catch (err) {
      toast((err as Error).message, "error");
      setBusy(false);
    }
  }
  return (
    <Modal label="Сбросить пароль" onClose={onClose} busy={busy}>
      <form className="users-form" onSubmit={(e) => void submit(e)}>
        <h2>Сбросить пароль</h2>
        <p>Пользователь {user.name} ({user.login}) будет разлогинен на всех устройствах и войдёт с новым паролем.</p>
        <PasswordField value={password} onChange={setPassword} disabled={busy} />
        <footer>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Отмена</button>
          <button type="submit" className="btn primary" disabled={busy || password.length < 8}>Сбросить</button>
        </footer>
      </form>
    </Modal>
  );
}

function Handoff({ login, password, onClose }: { login: string; password: string; onClose: () => void }) {
  const toast = useToast();
  const text = `Адрес: ${location.origin}\nЛогин: ${login}\nПароль: ${password}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast("Скопировано");
    } catch {
      toast("Не удалось скопировать, выделите текст вручную", "error");
    }
  }
  return (
    <Modal label="Передайте пользователю" onClose={onClose}>
      <div className="users-form">
        <h2>Передайте пользователю</h2>
        <pre className="users-handoff">{text}</pre>
        <p className="users-warn">Пароль показан один раз. После закрытия окна его нельзя будет посмотреть, только сбросить.</p>
        <footer>
          <button type="button" className="btn" onClick={() => void copy()}>Скопировать</button>
          <button type="button" className="btn primary" autoFocus onClick={onClose}>Готово</button>
        </footer>
      </div>
    </Modal>
  );
}

function DeleteConfirm({ user, onClose, onDone }: { user: HubUser; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      await deleteUser(user.login);
      toast("Пользователь удалён");
      onDone();
    } catch (err) {
      toast((err as Error).message, "error");
      setBusy(false);
    }
  }
  return (
    <Modal label="Удалить пользователя" onClose={onClose} busy={busy}>
      <h3>Удалить пользователя?</h3>
      <p>{user.name} ({user.login}) потеряет доступ к хабу сразу же. Его посты, черновики и ассеты останутся, авторство сохранится.</p>
      <footer>
        <button type="button" className="btn" autoFocus disabled={busy} onClick={onClose}>Отмена</button>
        <button type="button" className="btn danger" disabled={busy} onClick={() => void remove()}>Удалить пользователя</button>
      </footer>
    </Modal>
  );
}

export function UsersPage() {
  const me = useMe();
  const toast = useToast();
  const users = useLive("profiles", fetchUsers);
  const drafts = useLive("drafts", fetchDrafts);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of drafts.data ?? []) if (!d.archivedAt) m.set(d.author, (m.get(d.author) ?? 0) + 1);
    return m;
  }, [drafts.data]);

  if (!me) return <div className="page hub-page accounts-page"><p>Загрузка…</p></div>;
  if (!me.admin) return <div className="page hub-page accounts-page pipeline"><div className="page-head pipeline-head"><h1><MarkerText>Нет доступа</MarkerText></h1></div><p>Управлять пользователями может только владелец хаба.</p></div>;

  const close = () => setDialog(null);
  const reload = () => users.reload();

  async function toggle(u: HubUser) {
    setBusy(u.login);
    try {
      await updateUser(u.login, { disabled: !u.disabled });
      toast(u.disabled ? "Пользователь включён" : "Пользователь отключён");
      reload();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page hub-page accounts-page pipeline users-page">
      <div className="page-head pipeline-head">
        <h1><MarkerText>Пользователи</MarkerText></h1>
        <div className="pipeline-tools">
          <button type="button" className="btn primary" onClick={() => setDialog({ kind: "create" })}>Добавить пользователя</button>
        </div>
      </div>
      <p className="users-lead">Управлять доступом команды может только владелец хаба.</p>
      {users.error && <p role="alert">{users.error}</p>}
      <div className="users-list">
        {users.data?.map((u) => {
          const st = statusOf(u);
          const manageable = u.source === "user";
          return (
            <article key={u.login} className={`user-card${u.disabled ? " off" : ""}`}>
              <div className="user-main">
                <Avatar login={u.login} size={44} />
                <div className="user-id">
                  <strong>{u.name}</strong>
                  <span>{u.login}{u.title ? ` · ${u.title}` : ""}</span>
                  {u.note && <em title="Заметка видна только вам">{u.note}</em>}
                </div>
              </div>
              <span className={`user-status ${st}`}>{STATUS[st]}</span>
              <dl className="user-meta">
                {u.createdAt && <div><dt>Создан</dt><dd>{dateOf(u.createdAt)}</dd></div>}
                <div><dt>Черновиков</dt><dd>{counts.get(u.login) ?? 0}</dd></div>
              </dl>
              <div className="user-actions">
                {manageable ? (
                  <>
                    <button type="button" className="btn" disabled={busy === u.login} onClick={() => setDialog({ kind: "edit", user: u })}>Изменить</button>
                    <button type="button" className="btn" disabled={busy === u.login} onClick={() => setDialog({ kind: "reset", user: u })}>Сбросить пароль</button>
                    <button type="button" className="btn" disabled={busy === u.login} onClick={() => void toggle(u)}>{u.disabled ? "Включить" : "Отключить"}</button>
                    <button type="button" className="btn danger" disabled={busy === u.login} onClick={() => setDialog({ kind: "delete", user: u })}>Удалить</button>
                  </>
                ) : (
                  <small>{u.source === "owner" ? "Пароль задаётся в настройках воркера" : "Задан секретом воркера, только чтение"}</small>
                )}
              </div>
            </article>
          );
        })}
        {!users.data && !users.error && <div className="pipeline-empty">Загрузка…</div>}
      </div>
      {dialog?.kind === "create" && <UserForm onClose={close} onDone={(next) => { reload(); setDialog(next ?? null); }} />}
      {dialog?.kind === "edit" && <UserForm user={dialog.user} onClose={close} onDone={() => { reload(); close(); }} />}
      {dialog?.kind === "reset" && <ResetForm user={dialog.user} onClose={close} onDone={(next) => { reload(); setDialog(next); }} />}
      {dialog?.kind === "delete" && <DeleteConfirm user={dialog.user} onClose={close} onDone={() => { reload(); close(); }} />}
      {dialog?.kind === "handoff" && <Handoff login={dialog.login} password={dialog.password} onClose={close} />}
    </div>
  );
}
