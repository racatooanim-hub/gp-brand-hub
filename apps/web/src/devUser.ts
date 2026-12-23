export const DEV_USERS = ["local", "anna", "boris", "vera"];
const KEY = "gp.devUser";

export const devUser = () => (import.meta.env.DEV ? localStorage.getItem(KEY) || "local" : "local");
export function setDevUser(login: string) {
  localStorage.setItem(KEY, login);
  location.reload();
}

if (import.meta.env.DEV && import.meta.env.MODE !== "cloud" && import.meta.env.VITE_STATIC !== "1") {
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!/^(?:https?:\/\/[^/]+)?\/api\//.test(url)) return original(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has("x-dev-user")) headers.set("x-dev-user", devUser());
    return original(input, { ...init, headers });
  };
}
