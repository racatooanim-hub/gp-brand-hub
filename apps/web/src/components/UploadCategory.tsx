import { useEffect, useRef } from "react";
import { ASSET_CATEGORIES, type AssetCategory } from "@gp/core";

const primary = ["photos", "ui-photos", "3d", "abstract"];
const categories = [...primary.map(id => ASSET_CATEGORIES.find(c => c.id === id)!), ...ASSET_CATEGORIES.filter(c => !primary.includes(c.id))];

export function UploadCategory({ onPick, onClose }: { onPick: (category: AssetCategory) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog className="upload-category" ref={ref} aria-label="Категория для загрузки" onCancel={onClose} onKeyDown={e => e.stopPropagation()}>
      <h3>Выберите категорию</h3>
      <div>
        {categories.map(c => (
          <button key={c.id} className="btn" onClick={() => onPick(c.id)}>
            {c.id === "3d" ? "3D-модель" : c.id === "abstract" ? "Абстракции" : c.label}
          </button>
        ))}
      </div>
      <button className="btn ghost" onClick={onClose}>Отмена</button>
    </dialog>
  );
}
