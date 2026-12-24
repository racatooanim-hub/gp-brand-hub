import type { PostData, TextValue } from "@gp/core";

type Props = {
  field: string;
  style: "marker" | "color";
  change: (apply: (data: PostData) => PostData, options: {separate: true}) => void;
};

export function HighlightTools({ field, style, change }: Props) {
  function apply(root: HTMLElement, mode: "color" | "marker" | "clear") {
    const input = root.closest(".ff")?.querySelector<HTMLTextAreaElement>("textarea:focus");
    const lang = input?.dataset.lang as "ru" | "en" | undefined;
    const value = input?.value ?? "";
    let start = input?.selectionStart ?? 0, end = input?.selectionEnd ?? 0;
    while (start < end && /\s/.test(value[start])) start++;
    while (end > start && /\s/.test(value[end - 1])) end--;
    const selected = start < end;
    const strip = (text: string) => text.replace(/\*/g, "");
    const decorate = (text: string) => {
      if (!selected) return mode === "clear" ? strip(text) : text;
      const left = text.slice(0, start), right = text.slice(end);
      const middle = strip(text.slice(start, end));
      const inside = (s: string) => s.split("*").length % 2 === 0;
      const mark = mode !== "clear";
      return (left + (inside(left) !== mark ? "*" : "") + middle + (inside(right) !== mark ? "*" : "") + right).replace(/\*\*/g, "");
    };
    change(data => {
      const current = data.fields[field] as TextValue | undefined;
      const next = { ru: current?.ru ?? "", en: current?.en ?? "" };
      if (lang && selected) next[lang] = decorate(value);
      else if (mode === "clear") {
        next.ru = strip(next.ru);
        next.en = strip(next.en);
      }
      return {
        ...data,
        ...(mode !== "clear" && {highlightStyles: {...data.highlightStyles, [field]: mode}}),
        ...(selected || mode === "clear" ? {fields: {...data.fields, [field]: next}} : {}),
      };
    }, {separate:true});
    if (input) input.setSelectionRange(end,end);
  }
  return <div className="highlight-tools" role="group" aria-label="Выделение текста" title="Выделите слова и нажмите «Цвет» или «Маркер». Стиль общий для RU и EN. Можно вводить *слова* вручную.">
    {(["color","marker","clear"] as const).map(mode =>
      <button key={mode} type="button" aria-pressed={mode === "clear" ? undefined : mode === style}
        onMouseDown={e => e.preventDefault()} onClick={e => apply(e.currentTarget, mode)}
        title={mode === "clear" ? "Снять выделение с фрагмента или со всего поля RU и EN" : "Применить к выбранным словам и всем акцентам этого поля RU и EN"}>
        {mode !== "clear" && <b aria-hidden="true" className={mode}>А</b>}
        {mode === "color" ? "Цвет" : mode === "marker" ? "Маркер" : "Снять"}
      </button>
    )}
  </div>;
}
