import type { AssetRef, ExtraImage, PostData } from "./types";

export function objectForFormat<T extends AssetRef | ExtraImage>(base: T, format: string): T {
  const local = base.byFormat?.[format];
  if (!local) return base;
  const identity = "id" in base ? { id: base.id } : {};
  return { ...identity, assetId: base.assetId, byFormat: base.byFormat, ...local } as T;
}

export function changeObject<T extends AssetRef | ExtraImage>(base: T, format: string, patch: Partial<T> | null): T {
  if (!format) return { ...base, ...patch };
  const byFormat: Record<string, unknown> = { ...base.byFormat };
  if (patch) {
    const current = objectForFormat(base, format);
    const { assetId, byFormat: previous, id, ...values } = { id: undefined, ...current, ...patch };
    byFormat[format] = values;
  } else {
    delete byFormat[format];
  }
  return { ...base, byFormat: Object.keys(byFormat).length ? byFormat : undefined };
}

export function objectsForFormat(data: PostData, format: string): PostData {
  let fields = data.fields;
  for (const [key, ref] of Object.entries(fields)) {
    if (ref && typeof ref === "object" && "assetId" in ref && ref.byFormat?.[format]) {
      if (fields === data.fields) fields = { ...fields };
      fields[key] = objectForFormat(ref, format);
    }
  }
  const extras = data.extras?.map(ex => objectForFormat(ex, format));
  return { ...data, fields, extras };
}
