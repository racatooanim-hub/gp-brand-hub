export type SaveState = "saved" | "saving" | "error";

export function draftWriter<T>(write: (value: T) => Promise<unknown>, onState: (state: SaveState) => void) {
  let saved = "";
  let latest: { key: string; value: T } | undefined;
  let active: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const dirty = () => !!active || (!!latest && latest.key !== saved);

  async function drain() {
    while (latest && latest.key !== saved) {
      const current = latest;
      await write(current.value);
      saved = current.key;
    }
  }

  function flush() {
    clearTimeout(timer);
    if (active) return active;
    if (!dirty()) return;
    onState("saving");
    active = drain().then(() => {
      active = undefined;
      if (dirty()) void flush();
      else onState("saved");
    }, () => {
      active = undefined;
      onState("error");
    });
    return active;
  }

  return {
    dirty, flush,
    init(value: T) { saved = JSON.stringify(value); },
    change(value: T) {
      latest = {key: JSON.stringify(value), value};
      clearTimeout(timer);
      onState(dirty() ? "saving" : "saved");
      if (!active && dirty()) timer = setTimeout(flush, 900);
    },
    discard() {
      clearTimeout(timer);
      latest = undefined;
    }
  };
}

const leaving = new Map<string, Promise<void>>();

export function flushOnLeave(id: string, writer: { flush(): Promise<void> | undefined }) {
  const pending = writer.flush();
  if (!pending) return;
  leaving.set(id, pending);
  void pending.finally(() => {
    if (leaving.get(id) === pending) leaving.delete(id);
  });
}

export async function afterDraftSave<T>(read: () => Promise<T>, id?: string): Promise<T> {
  if (id) await leaving.get(id);
  else await Promise.all(leaving.values());
  return read();
}
