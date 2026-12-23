export function entryModule(html: string): string | undefined {
  return html.match(/<script\b(?=[^>]*\btype=["']module["'])[^>]*\bsrc=["'](\/assets\/index-[\w-]+\.js)["']/i)?.[1];
}

export async function publishedModule(signal: AbortSignal) {
  const res = await fetch("/", { cache: "no-store", signal });
  if (!res.ok || !res.headers.get("content-type")?.includes("text/html")) return;
  return entryModule(await res.text());
}
