import { useState } from "react";
import { useMe } from "../profiles";

export type Owner = "mine" | "all";

export function useOwnerFilter() {
  const [mode, set] = useState<Owner>("all");
  const me = useMe();
  const keep = <T,>(items: T[], author: (item: T) => string | undefined | null) =>
    mode === "mine" ? items.filter((item) => !!me && author(item) === me.login) : items;
  return { mode, set, keep };
}

export function OwnerSeg({ mode, onChange, label = "Показывать" }: { mode: Owner; onChange: (m: Owner) => void; label?: string }) {
  return (
    <div className="owner-seg" role="radiogroup" aria-label={label}>
      {([["all", "Все"], ["mine", "Мои"]] as const).map(([id, title]) => (
        <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? "on" : ""} onClick={() => onChange(id)}>{title}</button>
      ))}
    </div>
  );
}
