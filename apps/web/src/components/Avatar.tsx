import { useProfiles } from "../profiles";

const PALETTE = ["#1FDB01", "#2EC4B6", "#5B8DEF", "#9B6BFF", "#F2B134", "#F2704B", "#E8559F"];

const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

const initials = (name: string) => {
  const words = name.trim().split(/[\s._-]+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
};

export function Avatar({ login, size = 24, title, override }: { login: string; size?: number; title?: string; override?: { name: string; avatar: string | null } }) {
  const { profileOf } = useProfiles();
  const p = override ? { ...profileOf(login), ...override } : profileOf(login);
  const shown = title ?? p.name;
  return (
    <span className="avatar" role="img" aria-label={shown} title={shown}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.4)), background: p.avatar ? undefined : PALETTE[hash(login) % PALETTE.length] }}>
      {p.avatar ? <img src={p.avatar} alt="" draggable={false} /> : initials(p.name || login)}
    </span>
  );
}

export function AuthorChip({ login, size = 20, prefix }: { login?: string | null; size?: number; prefix?: string }) {
  const { profileOf } = useProfiles();
  if (!login) return <span className="author-chip none" title="Автор не указан">без автора</span>;
  return (
    <span className="author-chip" title={(prefix ? prefix + ": " : "") + profileOf(login).name}>
      <Avatar login={login} size={size} />
      <span>{profileOf(login).name}</span>
    </span>
  );
}
