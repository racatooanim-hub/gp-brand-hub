import { useMemo, useState } from "react";
import { putFile } from "../api";
import { useToast } from "../toast";

interface Props {
  name: string; // ключ файла на сервере: tokens, glossary, voice, formats, logos
  title: string;
  initial: unknown; // объект для JSON-файлов, строка для voice
  onClose: () => void;
}

/** Редактор файла бренда. JSON проверяется на лету, сервер дополнительно проверяет смысл. */
export function FileEditor({ name, title, initial, onClose }: Props) {
  const isText = typeof initial === "string";
  const [text, setText] = useState(isText ? (initial as string) : JSON.stringify(initial, null, 2));
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const syntaxError = useMemo(() => {
    if (isText) return null;
    try {
      JSON.parse(text);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }, [text, isText]);

  async function save() {
    setSaving(true);
    setServerError(null);
    try {
      await putFile(name, isText ? text : JSON.parse(text));
      toast(`Сохранено: ${title}`);
      onClose();
    } catch (e) {
      setServerError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const error = syntaxError ?? serverError;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={`Редактирование ${title}`}>
        <header>
          <h3>{title}</h3>
          <button className="btn ghost" onClick={onClose}>
            Закрыть
          </button>
        </header>
        <textarea
          className="code"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
        {error && <p className="form-error">{error}</p>}
        <footer>
          <span className="muted">Изменения сразу видны всем: разделам бренда, студии и промптам.</span>
          <button className="btn primary" disabled={!!syntaxError || saving} onClick={save}>
            {saving ? "Сохраняю…" : "Сохранить"}
          </button>
        </footer>
      </div>
    </div>
  );
}
