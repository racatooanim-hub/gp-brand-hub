export interface Profile {
  login: string;
  name: string;
  avatar: string | null;
  updatedAt: string | null;
}

export const NAME_MAX = 40;
export const AVATAR_MAX = 82000;
const AVATAR_RE = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export const stubProfile = (login: string, name = login): Profile => ({ login, name, avatar: null, updatedAt: null });

export function parseProfilePatch(body: unknown): { error: string; status: 400 | 413 } | { name?: string; avatar?: string | null } {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: { name?: string; avatar?: string | null } = {};
  if (b.name !== undefined) {
    if (typeof b.name !== "string") return { error: "Некорректное имя", status: 400 };
    const name = b.name.trim();
    if (name.length > NAME_MAX) return { error: `Имя не длиннее ${NAME_MAX} символов`, status: 400 };
    out.name = name;
  }
  if (b.avatar !== undefined) {
    if (b.avatar === null) out.avatar = null;
    else if (typeof b.avatar !== "string" || !AVATAR_RE.test(b.avatar)) return { error: "Аватарка должна быть картинкой webp, png или jpeg", status: 400 };
    else if (b.avatar.length > AVATAR_MAX) return { error: "Аватарка слишком большая, нужна до 60 КБ", status: 413 };
    else out.avatar = b.avatar;
  }
  return out;
}

