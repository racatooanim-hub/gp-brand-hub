import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { STATIC, fetchMe, fetchProfiles, saveMe, type Profile } from "./api";
import { useLive } from "./live";

const LOCAL_NAME = "Локальный пользователь";
const STATIC_ME: Profile = { login: "local", name: LOCAL_NAME, avatar: null };

interface ProfilesState {
  me: Profile | null;
  profiles: Record<string, Profile>;
  profileOf: (login: string) => Profile;
  update: (patch: { name?: string; avatar?: string | null }) => Promise<void>;
}

const Ctx = createContext<ProfilesState>({ me: null, profiles: {}, profileOf: (login) => ({ login, name: login, avatar: null }), update: async () => {} });

export function ProfilesProvider({ children }: { children: ReactNode }) {
  const me = useLive("profiles", () => (STATIC ? Promise.resolve(STATIC_ME) : fetchMe()));
  const list = useLive("profiles", () => (STATIC ? Promise.resolve<Profile[]>([]) : fetchProfiles()));
  const profiles = useMemo(() => Object.fromEntries((list.data ?? []).map((p) => [p.login, p])), [list.data]);
  const profileOf = useCallback(
    (login: string) => (login === me.data?.login ? me.data : profiles[login]) ?? { login, name: login === "local" ? LOCAL_NAME : login, avatar: null },
    [profiles, me.data],
  );
  const reloadMe = me.reload;
  const reloadList = list.reload;
  const update = useCallback(async (patch: { name?: string; avatar?: string | null }) => {
    await saveMe(patch);
    reloadMe();
    reloadList();
  }, [reloadMe, reloadList]);
  const value = useMemo(() => ({ me: me.data, profiles, profileOf, update }), [me.data, profiles, profileOf, update]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useProfiles = () => useContext(Ctx);
export const useMe = () => useContext(Ctx).me;
